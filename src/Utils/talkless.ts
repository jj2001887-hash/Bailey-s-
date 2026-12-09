import { readFile, writeFile } from 'fs/promises'
import { prepareWAMessageMedia } from './messages'

/**
 * TALKLESS TECH helpers for talkless-baileys.
 * Small, clean utilities on top of the Baileys socket:
 * custom pairing, status view/react and view-once unwrapping.
 * No hidden requests, no auto-follow, ever.
 */

type AnySocket = {
	requestPairingCode: (phoneNumber: string, customPairingCode?: string) => Promise<string>
	sendReceipt: (jid: string, participant: string | undefined, messageIds: string[], type: string) => Promise<void>
	sendMessage: (jid: string, content: any, options?: any) => Promise<any>
	waUploadToServer?: (stream: any, options: any) => Promise<any>
	sendPresenceUpdate?: (type: string, toJid?: string) => Promise<void>
	newsletterMetadata?: (type: 'invite' | 'jid', key: string) => Promise<any>
	newsletterReactMessage?: (jid: string, serverId: string, reaction?: string) => Promise<void>
	groupInviteCode?: (jid: string) => Promise<string | undefined>
	groupRevokeInvite?: (jid: string) => Promise<string | undefined>
	groupSettingUpdate?: (jid: string, setting: 'announcement' | 'not_announcement' | 'locked' | 'unlocked') => Promise<void>
	groupToggleEphemeral?: (jid: string, ephemeralExpiration: number) => Promise<void>
	groupMetadata?: (jid: string) => Promise<any>
	groupUpdateSubject?: (jid: string, subject: string) => Promise<void>
	groupUpdateDescription?: (jid: string, description?: string) => Promise<void>
	user?: { id?: string; lid?: string }
	sendNode?: (node: any) => Promise<void>
	newsletterFollow?: (jid: string) => Promise<any>
	newsletterUnfollow?: (jid: string) => Promise<any>
	groupAcceptInvite?: (code: string) => Promise<string | undefined>
	groupGetInviteInfo?: (code: string) => Promise<any>
}

type StatusKey = {
	id?: string | null
	remoteJid?: string | null
	participant?: string | null
	participantAlt?: string | null
	remoteJidAlt?: string | null
	/** Newer Baileys keys may carry these instead of the *Alt fields. */
	senderPn?: string | null
	senderLid?: string | null
}

const unique = (list: (string | null | undefined)[]) =>
	Array.from(new Set(list.filter((x): x is string => !!x)))

/** Request a pairing code, trying the custom code first, then random fallback. */
export const requestTalklessPairingCode = async (
	sock: AnySocket,
	phoneNumber: string,
	customCode?: string,
	retries = 3
): Promise<string> => {
	const phone = phoneNumber.replace(/[^0-9]/g, '')
	let lastError: unknown
	for (let attempt = 0; attempt < retries; attempt++) {
		try {
			return await sock.requestPairingCode(phone, attempt === 0 ? customCode : undefined)
		} catch (err) {
			lastError = err
			await new Promise(r => setTimeout(r, 700))
		}
	}
	throw lastError
}

// Phone-number <-> LID mapping. The packed WAProto in this fork has no
// remoteJidAlt / participantAlt fields on MessageKey, so the wire never
// populates them and the socket cannot fill them in. The bot can remember
// mappings itself instead — from `chats.phoneNumberShare` events and from a
// message key's senderPn / senderLid fields — and look them up when it
// builds status keys for viewStatus / reactToStatus.
const pnToLid = new Map<string, string>()
const lidToPn = new Map<string, string>()

const digitsOnly = (value: string) => value.replace(/[^0-9]/g, '')

/** Remember that a phone number and a LID belong to the same account. */
export const rememberLIDMapping = (phoneNumber: string, lid: string) => {
	const pn = digitsOnly(phoneNumber || '')
	const cleanLid = digitsOnly(lid || '')
	if (!pn || !cleanLid) return
	pnToLid.set(pn, cleanLid)
	lidToPn.set(cleanLid, pn)
}

/** LID for a phone number, if one has been remembered. */
export const getLIDForPN = (phoneNumber: string): string | undefined =>
	pnToLid.get(digitsOnly(phoneNumber || ''))

/** Phone number for a LID, if one has been remembered. */
export const getPNForLID = (lid: string): string | undefined =>
	lidToPn.get(digitsOnly(lid || ''))

const isLidJid = (jid: string) => jid.endsWith('@lid')
const isPnJid = (jid: string) => jid.endsWith('@s.whatsapp.net')
/** Strip a device suffix: '2547..:2@s.whatsapp.net' -> '2547..@s.whatsapp.net'. */
export const bareJid = (jid?: string | null): string | undefined =>
	jid ? String(jid).replace(/:\d+@/, '@') : undefined

/**
 * Author address forms for a status, best first.
 *
 * The exact incoming `participant` form comes first: for a LID-addressed
 * status that is `<lid>@lid`, and it is the only form WhatsApp reliably
 * registers a view/reaction against. Status stanzas carry NO
 * addressing_mode (upstream shape) — adding 'lid' makes WhatsApp silently
 * drop the view/reaction. Other known forms, then the remembered PN<->LID
 * counterpart, are fallbacks only — sending every form in parallel lets a
 * wrong-form stanza be accepted first and deduplicated, so the correct
 * form never registers.
 */
const statusAuthorForms = (key: StatusKey): string[] => {
	const forms = unique(
		[key.participant, key.participantAlt, key.remoteJidAlt, key.senderLid, key.senderPn].map(bareJid)
	)
	const exact = forms[0]
	if (exact) {
		const user = digitsOnly(exact.split('@')[0] || '')
		if (user && isLidJid(exact)) {
			const pn = getPNForLID(user)
			if (pn) forms.push(`${pn}@s.whatsapp.net`)
		} else if (user) {
			const lid = getLIDForPN(user)
			if (lid) forms.push(`${lid}@lid`)
		}
	}
	return unique(forms)
}

/**
 * Mark a status as viewed.
 *
 * Upstream stanza shape, proven live: ONE receipt
 * { id, to: 'status@broadcast', participant: <exact author>, type: 'read',
 *   t, class: 'status' } with NO addressing_mode. Adding
 * addressing_mode='lid' (an earlier theory) makes WhatsApp accept the
 * stanza but never show the view. Falls back to sendReceipt, then to the
 * author's other form, only if a send throws.
 */
export const viewStatus = async (sock: AnySocket, key: StatusKey) => {
	if (!key?.id) return
	const authors = statusAuthorForms(key)
	let lastError: unknown
	for (const author of authors) {
		try {
			if (typeof sock.sendNode === 'function') {
				await sock.sendNode({
					tag: 'receipt',
					attrs: {
						id: key.id,
						to: 'status@broadcast',
						participant: author,
						type: 'read',
						t: String(Math.floor(Date.now() / 1000)),
						class: 'status'
					},
					content: []
				})
			} else {
				await sock.sendReceipt('status@broadcast', author, [key.id!], 'read')
			}
			return author
		} catch (err) {
			lastError = err
		}
	}
	if (lastError) throw lastError
}

/** Your own JID forms (LID + phone), device suffix stripped. */
export const ownJidForms = (sock: AnySocket): string[] =>
	unique([bareJid(sock?.user?.lid), bareJid(sock?.user?.id)])

/** True when a status key belongs to the connected account itself.
 * WhatsApp never shows your own linked device as viewer/liker, so skip
 * view/react for your own statuses instead of debugging a test that
 * cannot pass. */
export const isOwnStatus = (sock: AnySocket, key: StatusKey): boolean => {
	const own = new Set(ownJidForms(sock))
	return statusAuthorForms(key).some(jid => own.has(jid))
}

/**
 * React to a status.
 *
 * Proven working shape: ONE addressing domain only —
 * statusJidList = [author, own] where both are @lid, or both are
 * @s.whatsapp.net — the reaction key's participant is the exact incoming
 * author form, and there is NO addressing_mode. A mixed 4-entry audience
 * ([authorLid, authorPn, ownLid, ownPn]) duplicates devices in the
 * sender-key fanout: WhatsApp ACKs it but the author never sees the
 * reaction. Fallbacks (exact author only, then the phone-number pair)
 * run only if a send throws.
 */
export const reactToStatus = async (sock: AnySocket, key: StatusKey, emoji = '❤️') => {
	if (!key?.id) return
	const authors = statusAuthorForms(key)
	const author = authors[0]
	if (!author) {
		return sock.sendMessage(
			'status@broadcast',
			{ react: { text: emoji, key: { ...key, remoteJid: 'status@broadcast' } } },
			{}
		)
	}
	const own = ownJidForms(sock)
	const ownSame = isLidJid(author) ? own.find(isLidJid) : own.find(isPnJid)
	const attempts: { participant: string; statusJidList: string[] }[] = [
		{ participant: author, statusJidList: unique([author, ownSame]) },
		{ participant: author, statusJidList: [author] }
	]
	const authorPn = authors.find(isPnJid)
	const ownPn = own.find(isPnJid)
	if (authorPn && authorPn !== author) {
		attempts.push({ participant: authorPn, statusJidList: unique([authorPn, ownPn]) })
	}
	let lastError: unknown
	for (const attempt of attempts) {
		try {
			return await sock.sendMessage(
				'status@broadcast',
				{
					react: {
						text: emoji,
						key: { ...key, remoteJid: 'status@broadcast', participant: attempt.participant, fromMe: false }
					}
				},
				{ statusJidList: attempt.statusJidList }
			)
		} catch (err) {
			lastError = err
		}
	}
	if (lastError) throw lastError
}

/** Unwrap view-once / ephemeral wrappers and return the inner message, if any. */
export const unwrapViewOnce = (message: any): any => {
	let msg = message
	for (let depth = 0; depth < 6 && msg; depth++) {
		const inner =
			msg.viewOnceMessage?.message ||
			msg.viewOnceMessageV2?.message ||
			msg.viewOnceMessageV2Extension?.message ||
			msg.ephemeralMessage?.message ||
			msg.documentWithCaptionMessage?.message
		if (!inner) break
		msg = inner
	}
	return msg
}

/** True when a message is (or wraps) a view-once photo, video or voice note. */
export const isViewOnceMessage = (message: any): boolean => {
	if (!message) return false
	return !!(
		message.viewOnceMessage ||
		message.viewOnceMessageV2 ||
		message.viewOnceMessageV2Extension ||
		message.imageMessage?.viewOnce ||
		message.videoMessage?.viewOnce ||
		message.audioMessage?.viewOnce
	)
}

/** Return the inner media of a view-once message: { kind, media } or null.
 * Use it with the bot's media downloader on the original wrapped message,
 * then resend the downloaded bytes as ordinary (non-view-once) media. */
export const getViewOnceMedia = (message: any): { kind: 'image' | 'video' | 'audio'; media: any } | null => {
	const inner = unwrapViewOnce(message)
	if (!inner) return null
	if (inner.imageMessage) return { kind: 'image', media: inner.imageMessage }
	if (inner.videoMessage) return { kind: 'video', media: inner.videoMessage }
	if (inner.audioMessage) return { kind: 'audio', media: inner.audioMessage }
	return null
}

/** Fetch the given app-state-sync key from the auth store (or undefined when absent). */
export const getAppStateSyncKey = async (authState: any, keyId: string): Promise<any> => {
	const { [keyId]: key } = await authState.keys.get('app-state-sync-key', [keyId])
	return key
}

// Key ids we already asked the phone for, so a missing key is requested once, not in a loop.
const appStateSyncKeyAsked = new Set<string>()

/**
 * Make sure our own app-state-sync key is present in the auth store.
 * Returns 'present' when it is already stored, 'requested' when it was just
 * asked for through `requestKey`, 'already-asked' when a request is already
 * in flight, or 'no-id' when the auth state has no key id at all.
 * The key is what lets the socket decode app-state sync data (chats, settings,
 * view-once state) — without it, synced data can arrive undecodable.
 */
export const ensureAppStateSyncKey = async (
	authState: any,
	requestKey: (keyIds: string[]) => Promise<unknown>,
	asked: Set<string> = appStateSyncKeyAsked
): Promise<'no-id' | 'present' | 'already-asked' | 'requested'> => {
	const keyId = authState?.creds?.myAppStateKeyId
	if (!keyId) return 'no-id'

	const stored = await authState.keys.get('app-state-sync-key', [keyId])
	if (stored[keyId]) return 'present'

	if (asked.has(keyId)) return 'already-asked'

	await requestKey([keyId])
	asked.add(keyId)
	return 'requested'
}

/** Build a vCard contact card (message builder helper). */
export const buildVCard = (name: string, phoneNumber: string, org = 'TALKLESS TECH') => {
	const phone = phoneNumber.replace(/[^0-9]/g, '')
	return [
		'BEGIN:VCARD',
		'VERSION:3.0',
		`FN:${name}`,
		`ORG:${org}`,
		`TEL;type=CELL;type=VOICE;waid=${phone}:+${phone}`,
		'END:VCARD'
	].join('\n')
}

/** Send a contact card to a chat. */
export const sendContact = async (sock: AnySocket, jid: string, name: string, phoneNumber: string) =>
	sock.sendMessage(jid, {
		contacts: { displayName: name, contacts: [{ vcard: buildVCard(name, phoneNumber) }] }
	})

const toJid = (phoneOrJid: string) =>
	phoneOrJid.includes('@') ? phoneOrJid : `${phoneOrJid.replace(/[^0-9]/g, '')}@s.whatsapp.net`

/** Block a contact by phone number or JID. */
export const blockContact = async (sock: any, phoneOrJid: string) =>
	sock.updateBlockStatus(toJid(phoneOrJid), 'block')

/** Unblock a contact by phone number or JID. */
export const unblockContact = async (sock: any, phoneOrJid: string) =>
	sock.updateBlockStatus(toJid(phoneOrJid), 'unblock')

/** Post a text status to a list of contacts. */
export const sendTextStatus = async (sock: AnySocket, text: string, statusJidList: string[]) =>
	sock.sendMessage('status@broadcast', { text }, { statusJidList: statusJidList.map(toJid) })

/** Send view-once image/video. */
export const sendViewOnce = async (sock: AnySocket, jid: string, media: any, caption?: string) => {
	const kind = media?.image ? 'image' : 'video'
	return sock.sendMessage(jid, { [kind]: media[kind], caption, viewOnce: true })
}

/** Fetch blocklist / privacy settings (thin clean wrappers). */
export const getBlocklist = async (sock: any) => sock.fetchBlocklist()
export const getPrivacySettings = async (sock: any, force = false) => sock.fetchPrivacySettings(force)

/** Change several privacy settings at once, e.g.
 * { last: 'contacts', online: 'match_last_seen', readreceipts: 'none', groupadd: 'contacts' }. */
export const updatePrivacySettings = async (sock: any, settings: Record<string, string>) =>
	sock.updatePrivacySettings(settings)

/** Business profile of a number (name, description, email, address, hours…). */
export const getBusinessProfile = async (sock: any, jid: string) => sock.getBusinessProfile(jid)

/** About/status text of one or more contacts. */
export const fetchStatus = async (sock: any, ...jids: string[]) => sock.fetchStatus(...jids)

/** Default disappearing-message timer for new chats, in seconds (0 = off). */
export const updateDefaultDisappearingMode = async (sock: any, seconds: number) =>
	sock.updateDefaultDisappearingMode(seconds)

/** Your own About text. */
export const updateProfileStatus = async (sock: any, status: string) => sock.updateProfileStatus(status)

/** Your own display name. */
export const updateProfileName = async (sock: any, name: string) => sock.updateProfileName(name)

/** Your own profile picture (Buffer, or a { url } / { stream } media upload). */
export const updateProfilePicture = async (sock: any, jid: string, media: any) =>
	sock.updateProfilePicture(jid, media)

/** Remove your own profile picture (pass your own JID) or a group's picture. */
export const removeProfilePicture = async (sock: any, jid: string) => sock.removeProfilePicture(jid)

/** Set a group's picture — the socket's updateProfilePicture works for groups too. */
export const setGroupPicture = async (sock: any, groupJid: string, media: any) =>
	sock.updateProfilePicture(groupJid, media)

/** Remove a group's picture. */
export const removeGroupPicture = async (sock: any, groupJid: string) => sock.removeProfilePicture(groupJid)

/** Profile picture URL of a contact or group. type 'image' = high resolution, 'preview' = low. */
export const getProfilePicture = async (sock: any, jid: string, type: 'preview' | 'image' = 'image') =>
	sock.profilePictureUrl(jid, type)

/** One privacy setting at a time. Values: 'all' | 'contacts' | 'contact_blacklist' | 'none'
 * (online also takes 'match_last_seen'; readreceipts takes 'all' | 'none'). */
export const setLastSeenPrivacy = async (sock: any, value: string) => sock.updateLastSeenPrivacy(value)
export const setOnlinePrivacy = async (sock: any, value: string) => sock.updateOnlinePrivacy(value)
export const setProfilePicturePrivacy = async (sock: any, value: string) =>
	sock.updateProfilePicturePrivacy(value)
export const setStatusPrivacy = async (sock: any, value: string) => sock.updateStatusPrivacy(value)
export const setReadReceiptsPrivacy = async (sock: any, value: string) =>
	sock.updateReadReceiptsPrivacy(value)
export const setGroupAddPrivacy = async (sock: any, value: string) => sock.updateGroupsAddPrivacy(value)
export const setCallPrivacy = async (sock: any, value: string) => sock.updateCallPrivacy(value)
export const setMessagesPrivacy = async (sock: any, value: string) => sock.updateMessagesPrivacy(value)
/** Turn link previews off (true) or on (false) in your own messages. */
export const setLinkPreviewsPrivacy = async (sock: any, disabled: boolean) =>
	sock.updateDisableLinkPreviewsPrivacy(disabled)

/** Short names for the batch privacy helpers. */
export const setPrivacy = updatePrivacySettings
export const getPrivacy = getPrivacySettings

/** Status audience (who sees your status) is the status privacy setting:
 * 'all' | 'contacts' | 'contact_blacklist' | 'none'. There is no separate
 * distribution-mode method in this library or in upstream Baileys. */
export const setStatusAudience = async (sock: any, value: string) => sock.updateStatusPrivacy(value)

/** Disappearing-message timer info for one or more chats (seconds, 0 = off). */
export const getDisappearingDuration = async (sock: any, ...jids: string[]) =>
	sock.fetchDisappearingDuration(...jids)

/** Meta AI bots available on this account. */
export const getBotList = async (sock: any) => sock.getBotListV2()

/** Subscribe to someone's online status (presence updates arrive as events). */
export const subscribePresence = async (sock: any, jid: string) => sock.presenceSubscribe(jid)

/** Create a WhatsApp call link. type 'audio' | 'video'; pass { startTime } (unix
 * seconds) to schedule it. Returns the link token — the full link is
 * https://call.whatsapp.com/<type>/<token>. */
export const createCallLink = async (sock: any, type: 'audio' | 'video', event?: { startTime: number }) =>
	sock.createCallLink(type, event)

/** Save a simple JSON store to a file. */
export const saveStoreToFile = async (filePath: string, store: any) => {
	const data = typeof store?.toJSON === 'function' ? store.toJSON() : store
	await writeFile(filePath, JSON.stringify(data, null, 2))
}

/** Load a simple JSON store from a file. Returns null if missing. */
export const loadStoreFromFile = async (filePath: string) => {
	try {
		return JSON.parse(await readFile(filePath, 'utf8'))
	} catch {
		return null
	}
}

/** TALKLESS TECH WhatsApp channel. Following is opt-in only: the bot owner
 * must call followTalklessChannel(sock) themselves. Never automatic. */
export const TALKLESS_CHANNEL_JID = '120363426406372312@newsletter'
export const followTalklessChannel = async (sock: any) => sock.newsletterFollow(TALKLESS_CHANNEL_JID)

// ---------------------------------------------------------------------------
// Buttons (interactive messages, native flow — the format WhatsApp shows now)
// ---------------------------------------------------------------------------

/** A button on an interactive message. Reply buttons send their id back
 * when tapped; URL buttons open a link; call buttons dial a number. */
export type TalklessButton =
	| { id: string; text: string }
	| { type: 'url'; text: string; url: string }
	| { type: 'call'; text: string; phone: string }

export type TalklessButtonsOptions = {
	footer?: string
	headerText?: string
	quoted?: any
	/** Prepared imageMessage (from prepareWAMessageMedia) for an IMAGE-header legacy buttons message. */
	imageMessage?: any
}

/** Build the interactive-message content for a text + buttons message.
 * Quick-reply buttons are capped at 3 by WhatsApp; extra reply buttons
 * are dropped so the message still sends instead of failing. */
export const buildButtonsMessage = (
	text: string,
	buttons: TalklessButton[],
	options: TalklessButtonsOptions = {}
) => {
	const nativeButtons = buttons
		.slice(0, 3)
		.map(button => {
			if ((button as any).type === 'url') {
				const b = button as { text: string; url: string }
				return { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: b.text, url: b.url, merchant_url: b.url }) }
			}
			if ((button as any).type === 'call') {
				const b = button as { text: string; phone: string }
				return { name: 'cta_call', buttonParamsJson: JSON.stringify({ display_text: b.text, phone_number: b.phone.replace(/[^0-9+]/g, '') }) }
			}
			const b = button as { id: string; text: string }
			return { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: b.text, id: b.id }) }
		})
	return {
		interactiveMessage: {
			body: { text },
			...(options.footer ? { footer: { text: options.footer } } : {}),
			...(options.headerText ? { header: { title: options.headerText, hasMediaAttachment: false } } : {}),
			nativeFlowMessage: { buttons: nativeButtons }
		}
	}
}

/** Send a text message with tappable buttons (reply / link / call). */
export const sendButtons = async (
	sock: AnySocket,
	jid: string,
	text: string,
	buttons: TalklessButton[],
	options: TalklessButtonsOptions = {}
) => sock.sendMessage(jid, buildButtonsMessage(text, buttons, options), options.quoted ? { quoted: options.quoted } : undefined)

/**
 * Build the legacy ButtonsMessage content for a text + buttons message.
 * WhatsApp restricts native-flow interactive messages on accounts that are
 * not Business API partners, so those can arrive without visible buttons;
 * the legacy format is the one regular accounts have rendered for years.
 * Quick replies use type 1; URL/call buttons use type 2 (native flow info).
 * Capped at 3 buttons, like the native format.
 */
export const buildLegacyButtonsMessage = (
	text: string,
	buttons: TalklessButton[],
	options: TalklessButtonsOptions = {}
) => {
	const legacyButtons = buttons
		.slice(0, 3)
		.map(button => {
			if ((button as any).type === 'url') {
				const b = button as { text: string; url: string }
				return {
					buttonId: `url:${b.url}`,
					buttonText: { displayText: b.text },
					type: 2,
					nativeFlowInfo: { name: 'cta_url', paramsJson: JSON.stringify({ display_text: b.text, url: b.url, merchant_url: b.url }) }
				}
			}
			if ((button as any).type === 'call') {
				const b = button as { text: string; phone: string }
				return {
					buttonId: `call:${b.phone}`,
					buttonText: { displayText: b.text },
					type: 2,
					nativeFlowInfo: { name: 'cta_call', paramsJson: JSON.stringify({ display_text: b.text, phone_number: b.phone.replace(/[^0-9+]/g, '') }) }
				}
			}
			const b = button as { id: string; text: string }
			return { buttonId: b.id, buttonText: { displayText: b.text }, type: 1 }
		})
	return {
		buttonsMessage: {
			contentText: text,
			...(options.footer ? { footerText: options.footer } : {}),
			// IMAGE header (4) is the format other talkless bots send for
			// their menus — the one that still renders green quick-reply
			// buttons. Plain text uses the EMPTY header (1).
			headerType: options.imageMessage ? 4 : 1,
			...(options.imageMessage ? { imageMessage: options.imageMessage } : {}),
			buttons: legacyButtons
		}
	}
}

/**
 * Send a legacy ButtonsMessage with an IMAGE header — the menu format other
 * talkless bots (wolfsocket) use, with the picture on top and green
 * quick-reply buttons underneath. Uploads the image first, then sends.
 */
export const sendLegacyButtonsWithImage = async (
	sock: AnySocket,
	jid: string,
	{ image, text, buttons, footer }: { image: any; text: string; buttons: TalklessButton[]; footer?: string },
	options: TalklessButtonsOptions = {}
) => {
	if (!sock.waUploadToServer) throw new Error('socket has no media upload function')
	const { imageMessage } = await prepareWAMessageMedia({ image }, { upload: sock.waUploadToServer })
	return sock.sendMessage(jid, buildLegacyButtonsMessage(text, buttons, { footer, imageMessage }), options.quoted ? { quoted: options.quoted } : undefined)
}

/** Send a text message with legacy-format tappable buttons (reply / link / call). */
export const sendLegacyButtons = async (
	sock: AnySocket,
	jid: string,
	text: string,
	buttons: TalklessButton[],
	options: TalklessButtonsOptions = {}
) => sock.sendMessage(jid, buildLegacyButtonsMessage(text, buttons, options), options.quoted ? { quoted: options.quoted } : undefined)

/**
 * Download the media inside a view-once message. Tries the original wrapped
 * message first (Baileys unwraps it internally), then the unwrapped inner
 * message. Pass Baileys' downloadMediaMessage as the first argument.
 * Throws the last error when neither attempt works — most often because the
 * quoted copy WhatsApp sends has an empty media key, so callers should pass
 * the original message as received from the socket, not the quoted copy.
 */
export const downloadViewOnceMedia = async (
	downloadMediaMessage: (message: any, type: 'buffer', options?: any, ctx?: any) => Promise<Buffer>,
	message: any,
	options: any = {},
	ctx?: any
): Promise<Buffer> => {
	let lastError: any
	const attempts = [message]
	const inner = unwrapViewOnce(message?.message)
	if (inner && inner !== message?.message) {
		attempts.push({ ...message, message: inner })
	}
	for (const attempt of attempts) {
		try {
			return await downloadMediaMessage(attempt, 'buffer', options, ctx)
		} catch (e) {
			lastError = e
		}
	}
	throw lastError
}

/** Read back which button a user tapped.
 * Returns { id, text } for a quick-reply button, or the raw response
 * text for a URL/call button tap, or null when the message is not a
 * button reply. Works with buttonsResponseMessage and with the
 * interactive native-flow response. */
export const parseButtonResponse = (message: any): { id: string; text?: string } | null => {
	const msg = unwrapViewOnce(message)
	const buttonsResponse = msg?.buttonsResponseMessage
	if (buttonsResponse?.selectedButtonId) {
		return { id: buttonsResponse.selectedButtonId, text: buttonsResponse.selectedDisplayText }
	}
	const interactive = msg?.interactiveResponseMessage
	const paramsJson = interactive?.nativeFlowResponseMessage?.paramsJson
	if (paramsJson) {
		try {
			const params = JSON.parse(paramsJson)
			if (params?.id) return { id: params.id, text: params.display_text }
		} catch { /* not a button response */ }
	}
	const listResponse = msg?.listResponseMessage
	if (listResponse?.singleSelectReply?.selectedRowId) {
		return { id: listResponse.singleSelectReply.selectedRowId, text: listResponse.title }
	}
	return null
}

/** Edit the text of a message you already sent. `key` is the sent message's key. */
export const editMessage = async (sock: AnySocket, jid: string, key: any, newText: string) =>
	sock.sendMessage(jid, { text: newText, edit: key })

/** Delete a message for everyone. `key` is the message's key; only your own
 * messages (or, in groups where you are admin, others') can be deleted. */
export const deleteMessage = async (sock: AnySocket, jid: string, key: any) =>
	sock.sendMessage(jid, { delete: key })

/** React to a message with an emoji. Pass '' to remove your reaction. */
export const sendReaction = async (sock: AnySocket, jid: string, key: any, emoji = '❤️') =>
	sock.sendMessage(jid, { react: { text: emoji, key } })

/** Send a single-select poll. `options` are the option labels (2-12). */
export const sendPoll = async (
	sock: AnySocket,
	jid: string,
	name: string,
	options: string[],
	selectableCount = 1
) => sock.sendMessage(jid, { poll: { name, values: options, selectableCount } })

/** Read a channel's metadata. Accepts a channel JID or an invite code. */
export const getNewsletterMetadata = async (sock: AnySocket, channel: string) => {
	if (typeof sock.newsletterMetadata !== 'function') {
		throw new Error('socket does not support newsletterMetadata')
	}
	const isJid = channel.endsWith('@newsletter')
	return sock.newsletterMetadata(isJid ? 'jid' : 'invite', channel)
}

/** Same as getNewsletterMetadata — read a channel's metadata by JID or invite code. */
export const fetchChannelInfo = getNewsletterMetadata

/** Send a text message to a channel you own/admin. Plain sendMessage to the
 * newsletter JID; WhatsApp only lets the channel owner/admin post. */
export const sendChannelText = async (sock: AnySocket, channelJid: string, text: string) =>
	sock.sendMessage(channelJid, { text })

/** Get a group's invite code (the part after chat.whatsapp.com/). */
export const getGroupInviteCode = async (sock: AnySocket, groupJid: string) => {
	if (typeof sock.groupInviteCode !== 'function') {
		throw new Error('socket does not support groupInviteCode')
	}
	return sock.groupInviteCode(groupJid)
}

/** Revoke a group's invite link and return the fresh invite code. */
export const revokeGroupInviteCode = async (sock: AnySocket, groupJid: string) => {
	if (typeof sock.groupRevokeInvite !== 'function') {
		throw new Error('socket does not support groupRevokeInvite')
	}
	return sock.groupRevokeInvite(groupJid)
}

export type TalklessPresence = 'available' | 'unavailable' | 'composing' | 'recording' | 'paused'

/** Set your presence — online, offline, typing, recording or paused.
 * Pass a JID to show it only to that chat; omit it for everyone. */
export const sendPresence = async (sock: AnySocket, type: TalklessPresence, toJid?: string) => {
	if (typeof sock.sendPresenceUpdate !== 'function') {
		throw new Error('socket does not support sendPresenceUpdate')
	}
	return sock.sendPresenceUpdate(type, toJid)
}

/** Disappearing-message durations (seconds) WhatsApp accepts. */
export const EPHEMERAL_DURATIONS = { off: 0, day: 86400, week: 604800, months: 7776000 } as const

// ---------------------------------------------------------------------------
// group management
// ---------------------------------------------------------------------------

/** Lock a group so only admins can send messages (announcement mode). */
export const lockGroup = async (sock: AnySocket, groupJid: string) => {
	if (typeof sock.groupSettingUpdate !== 'function') {
		throw new Error('socket does not support groupSettingUpdate')
	}
	return sock.groupSettingUpdate(groupJid, 'announcement')
}

/** Unlock a group so all members can send messages again. */
export const unlockGroup = async (sock: AnySocket, groupJid: string) => {
	if (typeof sock.groupSettingUpdate !== 'function') {
		throw new Error('socket does not support groupSettingUpdate')
	}
	return sock.groupSettingUpdate(groupJid, 'not_announcement')
}

/** Turn a group's disappearing messages on or off.
 * seconds: 0 = off, 86400 = 24 hours, 604800 = 7 days, 7776000 = 90 days
 * (see EPHEMERAL_DURATIONS). The bot must be a group admin. */
export const setDisappearingMessages = async (sock: AnySocket, groupJid: string, seconds: number) => {
	if (typeof sock.groupToggleEphemeral !== 'function') {
		throw new Error('socket does not support groupToggleEphemeral')
	}
	return sock.groupToggleEphemeral(groupJid, seconds)
}

/** Admin JIDs of a group, from its metadata. */
export const getGroupAdmins = async (sock: AnySocket, groupJid: string): Promise<string[]> => {
	if (typeof sock.groupMetadata !== 'function') {
		throw new Error('socket does not support groupMetadata')
	}
	const metadata = await sock.groupMetadata(groupJid)
	return (metadata?.participants || []).filter((p: any) => p.admin).map((p: any) => p.id)
}

/** Small summary of a group: id, name, description, member/admin counts,
 * admin JIDs and its current invite code (if the socket can fetch one). */
export const getGroupInfo = async (sock: AnySocket, groupJid: string) => {
	if (typeof sock.groupMetadata !== 'function') {
		throw new Error('socket does not support groupMetadata')
	}
	const metadata = await sock.groupMetadata(groupJid)
	if (!metadata) throw new Error('group not found')
	const participants = metadata.participants || []
	const admins = participants.filter((p: any) => p.admin)
	let inviteCode: string | undefined
	try {
		inviteCode = typeof sock.groupInviteCode === 'function'
			? await sock.groupInviteCode(groupJid)
			: undefined
	} catch {
		inviteCode = undefined
	}
	return {
		id: metadata.id,
		subject: metadata.subject,
		description: metadata.desc || '',
		memberCount: participants.length,
		adminCount: admins.length,
		admins: admins.map((p: any) => p.id),
		inviteCode,
	}
}

/** Change a group's name (subject). The bot must be a group admin. */
export const setGroupSubject = async (sock: AnySocket, groupJid: string, subject: string) => {
	if (typeof sock.groupUpdateSubject !== 'function') {
		throw new Error('socket does not support groupUpdateSubject')
	}
	return sock.groupUpdateSubject(groupJid, subject)
}

/** Change a group's description. The bot must be a group admin. */
export const setGroupDescription = async (sock: AnySocket, groupJid: string, description: string) => {
	if (typeof sock.groupUpdateDescription !== 'function') {
		throw new Error('socket does not support groupUpdateDescription')
	}
	return sock.groupUpdateDescription(groupJid, description)
}

// ---------------------------------------------------------------------------
// disappearing (ephemeral) messages
// ---------------------------------------------------------------------------

/** Send a message that disappears after `seconds` (see EPHEMERAL_DURATIONS;
 * default 24 hours). Works for chats and groups; channels do not support it. */
export const sendEphemeral = async (sock: AnySocket, jid: string, content: any, seconds: number = EPHEMERAL_DURATIONS.day) =>
	sock.sendMessage(jid, content, { ephemeralExpiration: seconds })

// ---------------------------------------------------------------------------
// media
// ---------------------------------------------------------------------------

/** Download any message's media (image / video / audio / document) into a
 * Buffer. Same call shape as downloadViewOnceMedia: pass the library's
 * downloadMediaMessage, the message, and the usual options/ctx. */
export const downloadMediaToBuffer = async (
	downloadMediaMessage: (message: any, type: 'buffer', options?: any, ctx?: any) => Promise<Buffer>,
	message: any,
	options: any = {},
	ctx?: any
): Promise<Buffer> =>
	downloadMediaMessage(message, 'buffer', options, ctx)

// ---------------------------------------------------------------------------
// channel reactions
// ---------------------------------------------------------------------------

/** React to a message in a channel (newsletter). `serverId` is the message's
 * server id from a newsletter event. Pass '' (or omit) to remove the reaction. */
export const reactToChannel = async (sock: AnySocket, channelJid: string, serverId: string, reaction = '❤️') => {
	if (typeof sock.newsletterReactMessage !== 'function') {
		throw new Error('socket does not support newsletterReactMessage')
	}
	return sock.newsletterReactMessage(channelJid, serverId, reaction || undefined)
}


// ---------------------------------------------------------------------------
// channels & groups (explicit, opt-in only — never automatic)
// ---------------------------------------------------------------------------

/** Follow a channel by JID. Only ever call this when the account owner
 * asked for it — this library never follows anything on its own. */
export const followChannel = async (sock: AnySocket, channelJid: string) => {
	if (typeof sock.newsletterFollow !== 'function') throw new Error('socket does not support newsletterFollow')
	return sock.newsletterFollow(channelJid)
}

/** Unfollow a channel by JID. */
export const unfollowChannel = async (sock: AnySocket, channelJid: string) => {
	if (typeof sock.newsletterUnfollow !== 'function') throw new Error('socket does not support newsletterUnfollow')
	return sock.newsletterUnfollow(channelJid)
}

/** Extract the invite code from a chat.whatsapp.com link (or pass a bare code through). */
export const extractGroupInviteCode = (linkOrCode: string): string => {
	const match = String(linkOrCode).match(/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9_-]+)/)
	return match ? match[1]! : String(linkOrCode).trim()
}

/** Join a group from an invite link or code. Explicit call only.
 * Returns the group JID. Throws (e.g. 'not-authorized') when WhatsApp
 * rejects the invite for this account — revoked/expired link, or the
 * number was removed/blocked from that group. */
export const joinGroupByInvite = async (sock: AnySocket, linkOrCode: string) => {
	if (typeof sock.groupAcceptInvite !== 'function') throw new Error('socket does not support groupAcceptInvite')
	return sock.groupAcceptInvite(extractGroupInviteCode(linkOrCode))
}

/** Preview a group invite (name, size…) without joining. */
export const getGroupInviteInfo = async (sock: AnySocket, linkOrCode: string) => {
	if (typeof sock.groupGetInviteInfo !== 'function') throw new Error('socket does not support groupGetInviteInfo')
	return sock.groupGetInviteInfo(extractGroupInviteCode(linkOrCode))
}

// ---------------------------------------------------------------------------
// anti-replay / anti-repetition guard
// ---------------------------------------------------------------------------

export type ReplayGuardOptions = {
	/** How long a seen message id is remembered. Default 48 hours. */
	ttlMs?: number
	/** Max remembered ids (oldest evicted first). Default 10000. */
	maxEntries?: number
	/** Messages older than this are treated as replay. Default 10 minutes. */
	maxAgeMs?: number
}

/** Message timestamp in ms, handling Baileys' number | Long shapes. */
export const messageTimestampMs = (msg: any): number => {
	let t = msg?.messageTimestamp
	if (t && typeof t === 'object') t = t.low
	const ms = Number(t) * 1000
	return Number.isFinite(ms) ? ms : 0
}

/** True when a message is fresh (not history-sync replay). */
export const isFreshMessage = (msg: any, maxAgeMs = 10 * 60 * 1000, now = Date.now()): boolean => {
	const ms = messageTimestampMs(msg)
	return ms > 0 && now - ms < maxAgeMs && ms - now < maxAgeMs
}

/**
 * Anti-repetition guard for bots. WhatsApp re-delivers history on every
 * reconnect (messages.upsert type 'append', plus stale 'notify' copies,
 * sometimes in both LID and phone-number form). Claim each message id
 * once — keyed on the id alone, so dual-form delivery still claims once —
 * and only process fresh 'notify' messages:
 *
 *   const guard = createReplayGuard()
 *   sock.ev.on('messages.upsert', ({ messages, type }) => {
 *     for (const msg of messages) {
 *       if (!guard.shouldProcess(msg, type)) continue
 *       // handle command exactly once
 *     }
 *   })
 *
 * For multi-process/multi-tenant bots, back the claim with shared storage
 * (e.g. an atomic create-if-absent file or DB row per id): an in-memory
 * guard only dedupes within one process.
 */
export const createReplayGuard = (options: ReplayGuardOptions = {}) => {
	const ttlMs = options.ttlMs ?? 48 * 60 * 60 * 1000
	const maxEntries = options.maxEntries ?? 10000
	const maxAgeMs = options.maxAgeMs ?? 10 * 60 * 1000
	const seen = new Map<string, number>()
	const prune = (now: number) => {
		for (const [id, at] of seen) {
			if (now - at > ttlMs) seen.delete(id)
			else break
		}
		while (seen.size > maxEntries) {
			const oldest = seen.keys().next().value
			if (oldest === undefined) break
			seen.delete(oldest)
		}
	}
	/** Claim a message id. True = first time (process it), false = duplicate. */
	const claim = (id?: string | null, now = Date.now()): boolean => {
		if (!id) return false
		prune(now)
		if (seen.has(id)) return false
		seen.set(id, now)
		return true
	}
	/** Full check: fresh 'notify' message, claimed exactly once. */
	const shouldProcess = (msg: any, upsertType?: string, now = Date.now()): boolean => {
		if (upsertType && upsertType !== 'notify') return false
		if (!isFreshMessage(msg, maxAgeMs, now)) return false
		return claim(msg?.key?.id, now)
	}
	return { claim, shouldProcess, size: () => seen.size, clear: () => seen.clear() }
}

// ---------------------------------------------------------------------------
// poll results
// ---------------------------------------------------------------------------

/** Poll results, grouped by option: getPollResults is the friendly name for
 * getAggregateVotesInPollMessage — pass the poll creation message (with its
 * pollUpdates) and your own JID, get back [{ name, voters }]. */
export { getAggregateVotesInPollMessage as getPollResults } from './messages'
