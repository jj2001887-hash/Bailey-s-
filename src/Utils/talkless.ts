import { readFile, writeFile } from 'fs/promises'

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
}

type StatusKey = {
	id?: string | null
	remoteJid?: string | null
	participant?: string | null
	participantAlt?: string | null
	remoteJidAlt?: string | null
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

/** Mark a status as viewed, trying both author address forms (phone + LID). */
export const viewStatus = async (sock: AnySocket, key: StatusKey) => {
	if (!key?.id) return
	const authors = unique([key.participant, key.participantAlt, key.remoteJidAlt])
	await Promise.allSettled(
		authors.map(author => sock.sendReceipt('status@broadcast', author, [key.id!], 'read'))
	)
}

/** React to a status, sending to both author address forms when known. */
export const reactToStatus = async (sock: AnySocket, key: StatusKey, emoji = '❤️') => {
	if (!key?.id) return
	const authors = unique([key.participant, key.participantAlt, key.remoteJidAlt])
	const statusJidList = authors.length ? authors : undefined
	await sock.sendMessage(
		'status@broadcast',
		{ react: { text: emoji, key: { ...key, remoteJid: 'status@broadcast' } } },
		{ statusJidList }
	)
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
export const getPrivacySettings = async (sock: any) => sock.fetchPrivacySettings()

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
