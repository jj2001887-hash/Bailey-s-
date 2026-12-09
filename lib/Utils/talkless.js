import { readFile, writeFile } from 'fs/promises';
import { prepareWAMessageMedia } from './messages.js';
const unique = (list) => Array.from(new Set(list.filter((x) => !!x)));
/** Request a pairing code, trying the custom code first, then random fallback. */
export const requestTalklessPairingCode = async (sock, phoneNumber, customCode, retries = 3) => {
    const phone = phoneNumber.replace(/[^0-9]/g, '');
    let lastError;
    for (let attempt = 0; attempt < retries; attempt++) {
        try {
            return await sock.requestPairingCode(phone, attempt === 0 ? customCode : undefined);
        }
        catch (err) {
            lastError = err;
            await new Promise(r => setTimeout(r, 700));
        }
    }
    throw lastError;
};
// Phone-number <-> LID mapping (see src/Utils/talkless.ts for rationale).
const pnToLid = new Map();
const lidToPn = new Map();
const digitsOnly = (value) => value.replace(/[^0-9]/g, '');
export const rememberLIDMapping = (phoneNumber, lid) => {
    const pn = digitsOnly(phoneNumber || '');
    const cleanLid = digitsOnly(lid || '');
    if (!pn || !cleanLid)
        return;
    pnToLid.set(pn, cleanLid);
    lidToPn.set(cleanLid, pn);
};
export const getLIDForPN = (phoneNumber) => pnToLid.get(digitsOnly(phoneNumber || ''));
export const getPNForLID = (lid) => lidToPn.get(digitsOnly(lid || ''));
const isLidJid = (jid) => jid.endsWith('@lid');
const isPnJid = (jid) => jid.endsWith('@s.whatsapp.net');
// Exact incoming participant form first; other forms / remembered
// counterpart are fallbacks only. Parallel wrong-form sends can be
// accepted first and deduplicated so the correct form never registers.
const statusAuthorForms = (key) => {
    const forms = unique([key.participant, key.participantAlt, key.remoteJidAlt, key.senderLid, key.senderPn]);
    const exact = forms[0];
    if (exact) {
        const user = digitsOnly(exact.split('@')[0] || '');
        if (user && isLidJid(exact)) {
            const pn = getPNForLID(user);
            if (pn)
                forms.push(`${pn}@s.whatsapp.net`);
        }
        else if (user) {
            const lid = getLIDForPN(user);
            if (lid)
                forms.push(`${lid}@lid`);
        }
    }
    return unique(forms);
};
/** Mark a status as viewed: one receipt, exact author form first. */
export const bareJid = (jid) => jid ? String(jid).replace(/:\d+@/, '@') : undefined;
export const viewStatus = async (sock, key) => {
    if (!key?.id)
        return;
    const authors = statusAuthorForms(key);
    let lastError;
    for (const author of authors) {
        try {
            if (typeof sock.sendNode === 'function') {
                await sock.sendNode({
                    tag: 'receipt',
                    attrs: { id: key.id, to: 'status@broadcast', participant: author, type: 'read', t: String(Math.floor(Date.now() / 1000)), class: 'status' },
                    content: []
                });
            }
            else {
                await sock.sendReceipt('status@broadcast', author, [key.id], 'read');
            }
            return author;
        }
        catch (err) {
            lastError = err;
        }
    }
    if (lastError)
        throw lastError;
};
export const ownJidForms = (sock) => unique([bareJid(sock?.user?.lid), bareJid(sock?.user?.id)]);
export const isOwnStatus = (sock, key) => {
    const own = new Set(ownJidForms(sock));
    return statusAuthorForms(key).some(jid => own.has(jid));
};
export const reactToStatus = async (sock, key, emoji = '❤️') => {
    if (!key?.id)
        return;
    const authors = statusAuthorForms(key);
    const author = authors[0];
    if (!author) {
        return sock.sendMessage('status@broadcast', { react: { text: emoji, key: { ...key, remoteJid: 'status@broadcast' } } }, {});
    }
    const own = ownJidForms(sock);
    const ownSame = isLidJid(author) ? own.find(isLidJid) : own.find(isPnJid);
    const attempts = [
        { participant: author, statusJidList: unique([author, ownSame]) },
        { participant: author, statusJidList: [author] }
    ];
    const authorPn = authors.find(isPnJid);
    const ownPn = own.find(isPnJid);
    if (authorPn && authorPn !== author) {
        attempts.push({ participant: authorPn, statusJidList: unique([authorPn, ownPn]) });
    }
    let lastError;
    for (const attempt of attempts) {
        try {
            return await sock.sendMessage('status@broadcast', { react: { text: emoji, key: { ...key, remoteJid: 'status@broadcast', participant: attempt.participant, fromMe: false } } }, { statusJidList: attempt.statusJidList });
        }
        catch (err) {
            lastError = err;
        }
    }
    if (lastError)
        throw lastError;
};
   }
    }
    if (lastError)
        throw lastError;
};
/** Unwrap view-once / ephemeral wrappers and return the inner message, if any. */
export const unwrapViewOnce = (message) => {
    let msg = message;
    for (let depth = 0; depth < 6 && msg; depth++) {
        const inner = msg.viewOnceMessage?.message ||
            msg.viewOnceMessageV2?.message ||
            msg.viewOnceMessageV2Extension?.message ||
            msg.ephemeralMessage?.message ||
            msg.documentWithCaptionMessage?.message;
        if (!inner)
            break;
        msg = inner;
    }
    return msg;
};
/** True when a message is (or wraps) a view-once photo, video or voice note. */
export const isViewOnceMessage = (message) => {
    if (!message)
        return false;
    return !!(message.viewOnceMessage ||
        message.viewOnceMessageV2 ||
        message.viewOnceMessageV2Extension ||
        message.imageMessage?.viewOnce ||
        message.videoMessage?.viewOnce ||
        message.audioMessage?.viewOnce);
};
/** Return the inner media of a view-once message: { kind, media } or null.
 * Use it with the bot's media downloader on the original wrapped message,
 * then resend the downloaded bytes as ordinary (non-view-once) media. */
export const getViewOnceMedia = (message) => {
    const inner = unwrapViewOnce(message);
    if (!inner)
        return null;
    if (inner.imageMessage)
        return { kind: 'image', media: inner.imageMessage };
    if (inner.videoMessage)
        return { kind: 'video', media: inner.videoMessage };
    if (inner.audioMessage)
        return { kind: 'audio', media: inner.audioMessage };
    return null;
};
/** Fetch the given app-state-sync key from the auth store (or undefined when absent). */
export const getAppStateSyncKey = async (authState, keyId) => {
    const { [keyId]: key } = await authState.keys.get('app-state-sync-key', [keyId]);
    return key;
};
// Key ids we already asked the phone for, so a missing key is requested once, not in a loop.
const appStateSyncKeyAsked = new Set();
/**
 * Make sure our own app-state-sync key is present in the auth store.
 * Returns 'present' when it is already stored, 'requested' when it was just
 * asked for through `requestKey`, 'already-asked' when a request is already
 * in flight, or 'no-id' when the auth state has no key id at all.
 * The key is what lets the socket decode app-state sync data (chats, settings,
 * view-once state) — without it, synced data can arrive undecodable.
 */
export const ensureAppStateSyncKey = async (authState, requestKey, asked = appStateSyncKeyAsked) => {
    const keyId = authState?.creds?.myAppStateKeyId;
    if (!keyId)
        return 'no-id';
    const stored = await authState.keys.get('app-state-sync-key', [keyId]);
    if (stored[keyId])
        return 'present';
    if (asked.has(keyId))
        return 'already-asked';
    await requestKey([keyId]);
    asked.add(keyId);
    return 'requested';
};
/** Build a vCard contact card (message builder helper). */
export const buildVCard = (name, phoneNumber, org = 'TALKLESS TECH') => {
    const phone = phoneNumber.replace(/[^0-9]/g, '');
    return [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${name}`,
        `ORG:${org}`,
        `TEL;type=CELL;type=VOICE;waid=${phone}:+${phone}`,
        'END:VCARD'
    ].join('\n');
};
/** Send a contact card to a chat. */
export const sendContact = async (sock, jid, name, phoneNumber) => sock.sendMessage(jid, {
    contacts: { displayName: name, contacts: [{ vcard: buildVCard(name, phoneNumber) }] }
});
const toJid = (phoneOrJid) => phoneOrJid.includes('@') ? phoneOrJid : `${phoneOrJid.replace(/[^0-9]/g, '')}@s.whatsapp.net`;
/** Block a contact by phone number or JID. */
export const blockContact = async (sock, phoneOrJid) => sock.updateBlockStatus(toJid(phoneOrJid), 'block');
/** Unblock a contact by phone number or JID. */
export const unblockContact = async (sock, phoneOrJid) => sock.updateBlockStatus(toJid(phoneOrJid), 'unblock');
/** Post a text status to a list of contacts. */
export const sendTextStatus = async (sock, text, statusJidList) => sock.sendMessage('status@broadcast', { text }, { statusJidList: statusJidList.map(toJid) });
/** Send view-once image/video. */
export const sendViewOnce = async (sock, jid, media, caption) => {
    const kind = media?.image ? 'image' : 'video';
    return sock.sendMessage(jid, { [kind]: media[kind], caption, viewOnce: true });
};
/** Fetch blocklist / privacy settings (thin clean wrappers). */
export const getBlocklist = async (sock) => sock.fetchBlocklist();
export const getPrivacySettings = async (sock, force = false) => sock.fetchPrivacySettings(force);
/** Change several privacy settings at once, e.g.
 * { last: 'contacts', online: 'match_last_seen', readreceipts: 'none', groupadd: 'contacts' }. */
export const updatePrivacySettings = async (sock, settings) => sock.updatePrivacySettings(settings);
/** Business profile of a number (name, description, email, address, hours…). */
export const getBusinessProfile = async (sock, jid) => sock.getBusinessProfile(jid);
/** About/status text of one or more contacts. */
export const fetchStatus = async (sock, ...jids) => sock.fetchStatus(...jids);
/** Default disappearing-message timer for new chats, in seconds (0 = off). */
export const updateDefaultDisappearingMode = async (sock, seconds) => sock.updateDefaultDisappearingMode(seconds);
/** Your own About text. */
export const updateProfileStatus = async (sock, status) => sock.updateProfileStatus(status);
/** Your own display name. */
export const updateProfileName = async (sock, name) => sock.updateProfileName(name);
/** Your own profile picture (Buffer, or a { url } / { stream } media upload). */
export const updateProfilePicture = async (sock, jid, media) => sock.updateProfilePicture(jid, media);
/** Remove your own profile picture (pass your own JID) or a group's picture. */
export const removeProfilePicture = async (sock, jid) => sock.removeProfilePicture(jid);
/** Set a group's picture — the socket's updateProfilePicture works for groups too. */
export const setGroupPicture = async (sock, groupJid, media) => sock.updateProfilePicture(groupJid, media);
/** Remove a group's picture. */
export const removeGroupPicture = async (sock, groupJid) => sock.removeProfilePicture(groupJid);
/** Profile picture URL of a contact or group. type 'image' = high resolution, 'preview' = low. */
export const getProfilePicture = async (sock, jid, type = 'image') => sock.profilePictureUrl(jid, type);
/** One privacy setting at a time. Values: 'all' | 'contacts' | 'contact_blacklist' | 'none'
 * (online also takes 'match_last_seen'; readreceipts takes 'all' | 'none'). */
export const setLastSeenPrivacy = async (sock, value) => sock.updateLastSeenPrivacy(value);
export const setOnlinePrivacy = async (sock, value) => sock.updateOnlinePrivacy(value);
export const setProfilePicturePrivacy = async (sock, value) => sock.updateProfilePicturePrivacy(value);
export const setStatusPrivacy = async (sock, value) => sock.updateStatusPrivacy(value);
export const setReadReceiptsPrivacy = async (sock, value) => sock.updateReadReceiptsPrivacy(value);
export const setGroupAddPrivacy = async (sock, value) => sock.updateGroupsAddPrivacy(value);
export const setCallPrivacy = async (sock, value) => sock.updateCallPrivacy(value);
export const setMessagesPrivacy = async (sock, value) => sock.updateMessagesPrivacy(value);
/** Turn link previews off (true) or on (false) in your own messages. */
export const setLinkPreviewsPrivacy = async (sock, disabled) => sock.updateDisableLinkPreviewsPrivacy(disabled);
/** Short names for the batch privacy helpers. */
export const setPrivacy = updatePrivacySettings;
export const getPrivacy = getPrivacySettings;
/** Status audience (who sees your status) is the status privacy setting:
 * 'all' | 'contacts' | 'contact_blacklist' | 'none'. There is no separate
 * distribution-mode method in this library or in upstream Baileys. */
export const setStatusAudience = async (sock, value) => sock.updateStatusPrivacy(value);
/** Disappearing-message timer info for one or more chats (seconds, 0 = off). */
export const getDisappearingDuration = async (sock, ...jids) => sock.fetchDisappearingDuration(...jids);
/** Meta AI bots available on this account. */
export const getBotList = async (sock) => sock.getBotListV2();
/** Subscribe to someone's online status (presence updates arrive as events). */
export const subscribePresence = async (sock, jid) => sock.presenceSubscribe(jid);
/** Create a WhatsApp call link. type 'audio' | 'video'; pass { startTime } (unix
 * seconds) to schedule it. Returns the link token — the full link is
 * https://call.whatsapp.com/<type>/<token>. */
export const createCallLink = async (sock, type, event) => sock.createCallLink(type, event);
/** Save a simple JSON store to a file. */
export const saveStoreToFile = async (filePath, store) => {
    const data = typeof store?.toJSON === 'function' ? store.toJSON() : store;
    await writeFile(filePath, JSON.stringify(data, null, 2));
};
/** Load a simple JSON store from a file. Returns null if missing. */
export const loadStoreFromFile = async (filePath) => {
    try {
        return JSON.parse(await readFile(filePath, 'utf8'));
    }
    catch {
        return null;
    }
};
/** TALKLESS TECH WhatsApp channel. Following is opt-in only: the bot owner
 * must call followTalklessChannel(sock) themselves. Never automatic. */
export const TALKLESS_CHANNEL_JID = '120363426406372312@newsletter';
export const followTalklessChannel = async (sock) => sock.newsletterFollow(TALKLESS_CHANNEL_JID);
/** Build the interactive-message content for a text + buttons message.
 * Quick-reply buttons are capped at 3 by WhatsApp; extra reply buttons
 * are dropped so the message still sends instead of failing. */
export const buildButtonsMessage = (text, buttons, options = {}) => {
    const nativeButtons = buttons
        .slice(0, 3)
        .map(button => {
        if (button.type === 'url') {
            const b = button;
            return { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: b.text, url: b.url, merchant_url: b.url }) };
        }
        if (button.type === 'call') {
            const b = button;
            return { name: 'cta_call', buttonParamsJson: JSON.stringify({ display_text: b.text, phone_number: b.phone.replace(/[^0-9+]/g, '') }) };
        }
        const b = button;
        return { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: b.text, id: b.id }) };
    });
    return {
        interactiveMessage: {
            body: { text },
            ...(options.footer ? { footer: { text: options.footer } } : {}),
            ...(options.headerText ? { header: { title: options.headerText, hasMediaAttachment: false } } : {}),
            nativeFlowMessage: { buttons: nativeButtons }
        }
    };
};
/** Send a text message with tappable buttons (reply / link / call). */
export const sendButtons = async (sock, jid, text, buttons, options = {}) => sock.sendMessage(jid, buildButtonsMessage(text, buttons, options), options.quoted ? { quoted: options.quoted } : undefined);
/**
 * Build the legacy ButtonsMessage content for a text + buttons message.
 * WhatsApp restricts native-flow interactive messages on accounts that are
 * not Business API partners, so those can arrive without visible buttons;
 * the legacy format is the one regular accounts have rendered for years.
 * Quick replies use type 1; URL/call buttons use type 2 (native flow info).
 * Capped at 3 buttons, like the native format.
 */
export const buildLegacyButtonsMessage = (text, buttons, options = {}) => {
    const legacyButtons = buttons
        .slice(0, 3)
        .map(button => {
        if (button.type === 'url') {
            const b = button;
            return {
                buttonId: `url:${b.url}`,
                buttonText: { displayText: b.text },
                type: 2,
                nativeFlowInfo: { name: 'cta_url', paramsJson: JSON.stringify({ display_text: b.text, url: b.url, merchant_url: b.url }) }
            };
        }
        if (button.type === 'call') {
            const b = button;
            return {
                buttonId: `call:${b.phone}`,
                buttonText: { displayText: b.text },
                type: 2,
                nativeFlowInfo: { name: 'cta_call', paramsJson: JSON.stringify({ display_text: b.text, phone_number: b.phone.replace(/[^0-9+]/g, '') }) }
            };
        }
        const b = button;
        return { buttonId: b.id, buttonText: { displayText: b.text }, type: 1 };
    });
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
    };
};
/**
 * Send a legacy ButtonsMessage with an IMAGE header — the menu format other
 * talkless bots (wolfsocket) use, with the picture on top and green
 * quick-reply buttons underneath. Uploads the image first, then sends.
 */
export const sendLegacyButtonsWithImage = async (sock, jid, { image, text, buttons, footer }, options = {}) => {
    if (!sock.waUploadToServer)
        throw new Error('socket has no media upload function');
    const { imageMessage } = await prepareWAMessageMedia({ image }, { upload: sock.waUploadToServer });
    return sock.sendMessage(jid, buildLegacyButtonsMessage(text, buttons, { footer, imageMessage }), options.quoted ? { quoted: options.quoted } : undefined);
};
/** Send a text message with legacy-format tappable buttons (reply / link / call). */
export const sendLegacyButtons = async (sock, jid, text, buttons, options = {}) => sock.sendMessage(jid, buildLegacyButtonsMessage(text, buttons, options), options.quoted ? { quoted: options.quoted } : undefined);
/**
 * Download the media inside a view-once message. Tries the original wrapped
 * message first (Baileys unwraps it internally), then the unwrapped inner
 * message. Pass Baileys' downloadMediaMessage as the first argument.
 * Throws the last error when neither attempt works — most often because the
 * quoted copy WhatsApp sends has an empty media key, so callers should pass
 * the original message as received from the socket, not the quoted copy.
 */
export const downloadViewOnceMedia = async (downloadMediaMessage, message, options = {}, ctx) => {
    let lastError;
    const attempts = [message];
    const inner = unwrapViewOnce(message?.message);
    if (inner && inner !== message?.message) {
        attempts.push({ ...message, message: inner });
    }
    for (const attempt of attempts) {
        try {
            return await downloadMediaMessage(attempt, 'buffer', options, ctx);
        }
        catch (e) {
            lastError = e;
        }
    }
    throw lastError;
};
/** Read back which button a user tapped.
 * Returns { id, text } for a quick-reply button, or the raw response
 * text for a URL/call button tap, or null when the message is not a
 * button reply. Works with buttonsResponseMessage and with the
 * interactive native-flow response. */
export const parseButtonResponse = (message) => {
    const msg = unwrapViewOnce(message);
    const buttonsResponse = msg?.buttonsResponseMessage;
    if (buttonsResponse?.selectedButtonId) {
        return { id: buttonsResponse.selectedButtonId, text: buttonsResponse.selectedDisplayText };
    }
    const interactive = msg?.interactiveResponseMessage;
    const paramsJson = interactive?.nativeFlowResponseMessage?.paramsJson;
    if (paramsJson) {
        try {
            const params = JSON.parse(paramsJson);
            if (params?.id)
                return { id: params.id, text: params.display_text };
        }
        catch { /* not a button response */ }
    }
    const listResponse = msg?.listResponseMessage;
    if (listResponse?.singleSelectReply?.selectedRowId) {
        return { id: listResponse.singleSelectReply.selectedRowId, text: listResponse.title };
    }
    return null;
};
/** Edit the text of a message you already sent. `key` is the sent message's key. */
export const editMessage = async (sock, jid, key, newText) => sock.sendMessage(jid, { text: newText, edit: key });
/** Delete a message for everyone. `key` is the message's key; only your own
 * messages (or, in groups where you are admin, others') can be deleted. */
export const deleteMessage = async (sock, jid, key) => sock.sendMessage(jid, { delete: key });
/** React to a message with an emoji. Pass '' to remove your reaction. */
export const sendReaction = async (sock, jid, key, emoji = '❤️') => sock.sendMessage(jid, { react: { text: emoji, key } });
/** Send a single-select poll. `options` are the option labels (2-12). */
export const sendPoll = async (sock, jid, name, options, selectableCount = 1) => sock.sendMessage(jid, { poll: { name, values: options, selectableCount } });
/** Read a channel's metadata. Accepts a channel JID or an invite code. */
export const getNewsletterMetadata = async (sock, channel) => {
    if (typeof sock.newsletterMetadata !== 'function') {
        throw new Error('socket does not support newsletterMetadata');
    }
    const isJid = channel.endsWith('@newsletter');
    return sock.newsletterMetadata(isJid ? 'jid' : 'invite', channel);
};
/** Same as getNewsletterMetadata — read a channel's metadata by JID or invite code. */
export const fetchChannelInfo = getNewsletterMetadata;
/** Send a text message to a channel you own/admin. Plain sendMessage to the
 * newsletter JID; WhatsApp only lets the channel owner/admin post. */
export const sendChannelText = async (sock, channelJid, text) => sock.sendMessage(channelJid, { text });
/** Get a group's invite code (the part after chat.whatsapp.com/). */
export const getGroupInviteCode = async (sock, groupJid) => {
    if (typeof sock.groupInviteCode !== 'function') {
        throw new Error('socket does not support groupInviteCode');
    }
    return sock.groupInviteCode(groupJid);
};
/** Revoke a group's invite link and return the fresh invite code. */
export const revokeGroupInviteCode = async (sock, groupJid) => {
    if (typeof sock.groupRevokeInvite !== 'function') {
        throw new Error('socket does not support groupRevokeInvite');
    }
    return sock.groupRevokeInvite(groupJid);
};
/** Set your presence — online, offline, typing, recording or paused.
 * Pass a JID to show it only to that chat; omit it for everyone. */
export const sendPresence = async (sock, type, toJid) => {
    if (typeof sock.sendPresenceUpdate !== 'function') {
        throw new Error('socket does not support sendPresenceUpdate');
    }
    return sock.sendPresenceUpdate(type, toJid);
};
/** Disappearing-message durations (seconds) WhatsApp accepts. */
export const EPHEMERAL_DURATIONS = { off: 0, day: 86400, week: 604800, months: 7776000 };
// ---------------------------------------------------------------------------
// group management
// ---------------------------------------------------------------------------
/** Lock a group so only admins can send messages (announcement mode). */
export const lockGroup = async (sock, groupJid) => {
    if (typeof sock.groupSettingUpdate !== 'function') {
        throw new Error('socket does not support groupSettingUpdate');
    }
    return sock.groupSettingUpdate(groupJid, 'announcement');
};
/** Unlock a group so all members can send messages again. */
export const unlockGroup = async (sock, groupJid) => {
    if (typeof sock.groupSettingUpdate !== 'function') {
        throw new Error('socket does not support groupSettingUpdate');
    }
    return sock.groupSettingUpdate(groupJid, 'not_announcement');
};
/** Turn a group's disappearing messages on or off.
 * seconds: 0 = off, 86400 = 24 hours, 604800 = 7 days, 7776000 = 90 days
 * (see EPHEMERAL_DURATIONS). The bot must be a group admin. */
export const setDisappearingMessages = async (sock, groupJid, seconds) => {
    if (typeof sock.groupToggleEphemeral !== 'function') {
        throw new Error('socket does not support groupToggleEphemeral');
    }
    return sock.groupToggleEphemeral(groupJid, seconds);
};
/** Admin JIDs of a group, from its metadata. */
export const getGroupAdmins = async (sock, groupJid) => {
    if (typeof sock.groupMetadata !== 'function') {
        throw new Error('socket does not support groupMetadata');
    }
    const metadata = await sock.groupMetadata(groupJid);
    return (metadata?.participants || []).filter((p) => p.admin).map((p) => p.id);
};
/** Small summary of a group: id, name, description, member/admin counts,
 * admin JIDs and its current invite code (if the socket can fetch one). */
export const getGroupInfo = async (sock, groupJid) => {
    if (typeof sock.groupMetadata !== 'function') {
        throw new Error('socket does not support groupMetadata');
    }
    const metadata = await sock.groupMetadata(groupJid);
    if (!metadata)
        throw new Error('group not found');
    const participants = metadata.participants || [];
    const admins = participants.filter((p) => p.admin);
    let inviteCode;
    try {
        inviteCode = typeof sock.groupInviteCode === 'function'
            ? await sock.groupInviteCode(groupJid)
            : undefined;
    }
    catch {
        inviteCode = undefined;
    }
    return {
        id: metadata.id,
        subject: metadata.subject,
        description: metadata.desc || '',
        memberCount: participants.length,
        adminCount: admins.length,
        admins: admins.map((p) => p.id),
        inviteCode,
    };
};
/** Change a group's name (subject). The bot must be a group admin. */
export const setGroupSubject = async (sock, groupJid, subject) => {
    if (typeof sock.groupUpdateSubject !== 'function') {
        throw new Error('socket does not support groupUpdateSubject');
    }
    return sock.groupUpdateSubject(groupJid, subject);
};
/** Change a group's description. The bot must be a group admin. */
export const setGroupDescription = async (sock, groupJid, description) => {
    if (typeof sock.groupUpdateDescription !== 'function') {
        throw new Error('socket does not support groupUpdateDescription');
    }
    return sock.groupUpdateDescription(groupJid, description);
};
// ---------------------------------------------------------------------------
// disappearing (ephemeral) messages
// ---------------------------------------------------------------------------
/** Send a message that disappears after `seconds` (see EPHEMERAL_DURATIONS;
 * default 24 hours). Works for chats and groups; channels do not support it. */
export const sendEphemeral = async (sock, jid, content, seconds = EPHEMERAL_DURATIONS.day) => sock.sendMessage(jid, content, { ephemeralExpiration: seconds });
// ---------------------------------------------------------------------------
// media
// ---------------------------------------------------------------------------
/** Download any message's media (image / video / audio / document) into a
 * Buffer. Same call shape as downloadViewOnceMedia: pass the library's
 * downloadMediaMessage, the message, and the usual options/ctx. */
export const downloadMediaToBuffer = async (downloadMediaMessage, message, options = {}, ctx) => downloadMediaMessage(message, 'buffer', options, ctx);
// ---------------------------------------------------------------------------
// channel reactions
// ---------------------------------------------------------------------------
/** React to a message in a channel (newsletter). `serverId` is the message's
 * server id from a newsletter event. Pass '' (or omit) to remove the reaction. */
export const reactToChannel = async (sock, channelJid, serverId, reaction = '❤️') => {
    if (typeof sock.newsletterReactMessage !== 'function') {
        throw new Error('socket does not support newsletterReactMessage');
    }
    return sock.newsletterReactMessage(channelJid, serverId, reaction || undefined);
};
// ---------------------------------------------------------------------------
// poll results
// ---------------------------------------------------------------------------
/** Poll results, grouped by option: getPollResults is the friendly name for
 * getAggregateVotesInPollMessage — pass the poll creation message (with its
 * pollUpdates) and your own JID, get back [{ name, voters }]. */
export { getAggregateVotesInPollMessage as getPollResults } from './messages.js';

export const followChannel = async (sock, channelJid) => {
    if (typeof sock.newsletterFollow !== 'function')
        throw new Error('socket does not support newsletterFollow');
    return sock.newsletterFollow(channelJid);
};
export const unfollowChannel = async (sock, channelJid) => {
    if (typeof sock.newsletterUnfollow !== 'function')
        throw new Error('socket does not support newsletterUnfollow');
    return sock.newsletterUnfollow(channelJid);
};
export const extractGroupInviteCode = (linkOrCode) => {
    const match = String(linkOrCode).match(/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9_-]+)/);
    return match ? match[1] : String(linkOrCode).trim();
};
export const joinGroupByInvite = async (sock, linkOrCode) => {
    if (typeof sock.groupAcceptInvite !== 'function')
        throw new Error('socket does not support groupAcceptInvite');
    return sock.groupAcceptInvite(extractGroupInviteCode(linkOrCode));
};
export const getGroupInviteInfo = async (sock, linkOrCode) => {
    if (typeof sock.groupGetInviteInfo !== 'function')
        throw new Error('socket does not support groupGetInviteInfo');
    return sock.groupGetInviteInfo(extractGroupInviteCode(linkOrCode));
};
export const messageTimestampMs = (msg) => {
    let t = msg?.messageTimestamp;
    if (t && typeof t === 'object')
        t = t.low;
    const ms = Number(t) * 1000;
    return Number.isFinite(ms) ? ms : 0;
};
export const isFreshMessage = (msg, maxAgeMs = 10 * 60 * 1000, now = Date.now()) => {
    const ms = messageTimestampMs(msg);
    return ms > 0 && now - ms < maxAgeMs && ms - now < maxAgeMs;
};
export const createReplayGuard = (options = {}) => {
    const ttlMs = options.ttlMs ?? 48 * 60 * 60 * 1000;
    const maxEntries = options.maxEntries ?? 10000;
    const maxAgeMs = options.maxAgeMs ?? 10 * 60 * 1000;
    const seen = new Map();
    const prune = (now) => {
        for (const [id, at] of seen) {
            if (now - at > ttlMs)
                seen.delete(id);
            else
                break;
        }
        while (seen.size > maxEntries) {
            const oldest = seen.keys().next().value;
            if (oldest === undefined)
                break;
            seen.delete(oldest);
        }
    };
    const claim = (id, now = Date.now()) => {
        if (!id)
            return false;
        prune(now);
        if (seen.has(id))
            return false;
        seen.set(id, now);
        return true;
    };
    const shouldProcess = (msg, upsertType, now = Date.now()) => {
        if (upsertType && upsertType !== 'notify')
            return false;
        if (!isFreshMessage(msg, maxAgeMs, now))
            return false;
        return claim(msg?.key?.id, now);
    };
    return { claim, shouldProcess, size: () => seen.size, clear: () => seen.clear() };
};
//# sourceMappingURL=talkless.js.map