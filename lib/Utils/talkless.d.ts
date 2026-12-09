/**
 * TALKLESS TECH helpers for talkless-baileys.
 * Small, clean utilities on top of the Baileys socket:
 * custom pairing, status view/react and view-once unwrapping.
 * No hidden requests, no auto-follow, ever.
 */
type AnySocket = {
    requestPairingCode: (phoneNumber: string, customPairingCode?: string) => Promise<string>;
    sendReceipt: (jid: string, participant: string | undefined, messageIds: string[], type: string) => Promise<void>;
    sendMessage: (jid: string, content: any, options?: any) => Promise<any>;
    waUploadToServer?: (stream: any, options: any) => Promise<any>;
    sendPresenceUpdate?: (type: string, toJid?: string) => Promise<void>;
    newsletterMetadata?: (type: 'invite' | 'jid', key: string) => Promise<any>;
    newsletterReactMessage?: (jid: string, serverId: string, reaction?: string) => Promise<void>;
    groupInviteCode?: (jid: string) => Promise<string | undefined>;
    groupRevokeInvite?: (jid: string) => Promise<string | undefined>;
    groupSettingUpdate?: (jid: string, setting: 'announcement' | 'not_announcement' | 'locked' | 'unlocked') => Promise<void>;
    groupToggleEphemeral?: (jid: string, ephemeralExpiration: number) => Promise<void>;
    groupMetadata?: (jid: string) => Promise<any>;
    groupUpdateSubject?: (jid: string, subject: string) => Promise<void>;
    groupUpdateDescription?: (jid: string, description?: string) => Promise<void>;
};
type StatusKey = {
    id?: string | null;
    remoteJid?: string | null;
    participant?: string | null;
    participantAlt?: string | null;
    remoteJidAlt?: string | null;
    senderPn?: string | null;
    senderLid?: string | null;
};
/** Request a pairing code, trying the custom code first, then random fallback. */
export declare const requestTalklessPairingCode: (sock: AnySocket, phoneNumber: string, customCode?: string, retries?: number) => Promise<string>;
/** Mark a status as viewed: one receipt, exact author form first. */
export declare const viewStatus: (sock: AnySocket, key: StatusKey) => Promise<void>;
/** Remember that a phone number and a LID belong to the same account. */
export declare const rememberLIDMapping: (phoneNumber: string, lid: string) => void;
/** LID for a phone number, if one has been remembered. */
export declare const getLIDForPN: (phoneNumber: string) => string | undefined;
/** Phone number for a LID, if one has been remembered. */
export declare const getPNForLID: (lid: string) => string | undefined;
/** React to a status: one send, single matching audience (exact author). */
export declare const reactToStatus: (sock: AnySocket, key: StatusKey, emoji?: string) => Promise<void>;
/** Unwrap view-once / ephemeral wrappers and return the inner message, if any. */
export declare const unwrapViewOnce: (message: any) => any;
/** True when a message is (or wraps) a view-once photo, video or voice note. */
export declare const isViewOnceMessage: (message: any) => boolean;
/** Return the inner media of a view-once message: { kind, media } or null.
 * Use it with the bot's media downloader on the original wrapped message,
 * then resend the downloaded bytes as ordinary (non-view-once) media. */
export declare const getViewOnceMedia: (message: any) => {
    kind: "image" | "video" | "audio";
    media: any;
} | null;
/** Fetch the given app-state-sync key from the auth store (or undefined when absent). */
export declare const getAppStateSyncKey: (authState: any, keyId: string) => Promise<any>;
/**
 * Make sure our own app-state-sync key is present in the auth store.
 * Returns 'present' when it is already stored, 'requested' when it was just
 * asked for through `requestKey`, 'already-asked' when a request is already
 * in flight, or 'no-id' when the auth state has no key id at all.
 * The key is what lets the socket decode app-state sync data (chats, settings,
 * view-once state) — without it, synced data can arrive undecodable.
 */
export declare const ensureAppStateSyncKey: (authState: any, requestKey: (keyIds: string[]) => Promise<unknown>, asked?: Set<string>) => Promise<"no-id" | "present" | "already-asked" | "requested">;
/** Build a vCard contact card (message builder helper). */
export declare const buildVCard: (name: string, phoneNumber: string, org?: string) => string;
/** Send a contact card to a chat. */
export declare const sendContact: (sock: AnySocket, jid: string, name: string, phoneNumber: string) => Promise<any>;
/** Block a contact by phone number or JID. */
export declare const blockContact: (sock: any, phoneOrJid: string) => Promise<any>;
/** Unblock a contact by phone number or JID. */
export declare const unblockContact: (sock: any, phoneOrJid: string) => Promise<any>;
/** Post a text status to a list of contacts. */
export declare const sendTextStatus: (sock: AnySocket, text: string, statusJidList: string[]) => Promise<any>;
/** Send view-once image/video. */
export declare const sendViewOnce: (sock: AnySocket, jid: string, media: any, caption?: string) => Promise<any>;
/** Fetch blocklist / privacy settings (thin clean wrappers). */
export declare const getBlocklist: (sock: any) => Promise<any>;
export declare const getPrivacySettings: (sock: any, force?: boolean) => Promise<any>;
/** Change several privacy settings at once, e.g.
 * { last: 'contacts', online: 'match_last_seen', readreceipts: 'none', groupadd: 'contacts' }. */
export declare const updatePrivacySettings: (sock: any, settings: Record<string, string>) => Promise<any>;
/** Business profile of a number (name, description, email, address, hours…). */
export declare const getBusinessProfile: (sock: any, jid: string) => Promise<any>;
/** About/status text of one or more contacts. */
export declare const fetchStatus: (sock: any, ...jids: string[]) => Promise<any>;
/** Default disappearing-message timer for new chats, in seconds (0 = off). */
export declare const updateDefaultDisappearingMode: (sock: any, seconds: number) => Promise<any>;
/** Your own About text. */
export declare const updateProfileStatus: (sock: any, status: string) => Promise<any>;
/** Your own display name. */
export declare const updateProfileName: (sock: any, name: string) => Promise<any>;
/** Your own profile picture (Buffer, or a { url } / { stream } media upload). */
export declare const updateProfilePicture: (sock: any, jid: string, media: any) => Promise<any>;
/** Remove your own profile picture (pass your own JID) or a group's picture. */
export declare const removeProfilePicture: (sock: any, jid: string) => Promise<any>;
/** Set a group's picture — the socket's updateProfilePicture works for groups too. */
export declare const setGroupPicture: (sock: any, groupJid: string, media: any) => Promise<any>;
/** Remove a group's picture. */
export declare const removeGroupPicture: (sock: any, groupJid: string) => Promise<any>;
/** Profile picture URL of a contact or group. type 'image' = high resolution, 'preview' = low. */
export declare const getProfilePicture: (sock: any, jid: string, type?: "preview" | "image") => Promise<any>;
/** One privacy setting at a time. Values: 'all' | 'contacts' | 'contact_blacklist' | 'none'
 * (online also takes 'match_last_seen'; readreceipts takes 'all' | 'none'). */
export declare const setLastSeenPrivacy: (sock: any, value: string) => Promise<any>;
export declare const setOnlinePrivacy: (sock: any, value: string) => Promise<any>;
export declare const setProfilePicturePrivacy: (sock: any, value: string) => Promise<any>;
export declare const setStatusPrivacy: (sock: any, value: string) => Promise<any>;
export declare const setReadReceiptsPrivacy: (sock: any, value: string) => Promise<any>;
export declare const setGroupAddPrivacy: (sock: any, value: string) => Promise<any>;
export declare const setCallPrivacy: (sock: any, value: string) => Promise<any>;
export declare const setMessagesPrivacy: (sock: any, value: string) => Promise<any>;
/** Turn link previews off (true) or on (false) in your own messages. */
export declare const setLinkPreviewsPrivacy: (sock: any, disabled: boolean) => Promise<any>;
/** Short names for the batch privacy helpers. */
export declare const setPrivacy: (sock: any, settings: Record<string, string>) => Promise<any>;
export declare const getPrivacy: (sock: any, force?: boolean) => Promise<any>;
/** Status audience (who sees your status) is the status privacy setting:
 * 'all' | 'contacts' | 'contact_blacklist' | 'none'. There is no separate
 * distribution-mode method in this library or in upstream Baileys. */
export declare const setStatusAudience: (sock: any, value: string) => Promise<any>;
/** Disappearing-message timer info for one or more chats (seconds, 0 = off). */
export declare const getDisappearingDuration: (sock: any, ...jids: string[]) => Promise<any>;
/** Meta AI bots available on this account. */
export declare const getBotList: (sock: any) => Promise<any>;
/** Subscribe to someone's online status (presence updates arrive as events). */
export declare const subscribePresence: (sock: any, jid: string) => Promise<any>;
/** Create a WhatsApp call link. type 'audio' | 'video'; pass { startTime } (unix
 * seconds) to schedule it. Returns the link token — the full link is
 * https://call.whatsapp.com/<type>/<token>. */
export declare const createCallLink: (sock: any, type: "audio" | "video", event?: {
    startTime: number;
}) => Promise<any>;
/** Save a simple JSON store to a file. */
export declare const saveStoreToFile: (filePath: string, store: any) => Promise<void>;
/** Load a simple JSON store from a file. Returns null if missing. */
export declare const loadStoreFromFile: (filePath: string) => Promise<any>;
/** TALKLESS TECH WhatsApp channel. Following is opt-in only: the bot owner
 * must call followTalklessChannel(sock) themselves. Never automatic. */
export declare const TALKLESS_CHANNEL_JID = "120363426406372312@newsletter";
export declare const followTalklessChannel: (sock: any) => Promise<any>;
/** A button on an interactive message. Reply buttons send their id back
 * when tapped; URL buttons open a link; call buttons dial a number. */
export type TalklessButton = {
    id: string;
    text: string;
} | {
    type: 'url';
    text: string;
    url: string;
} | {
    type: 'call';
    text: string;
    phone: string;
};
export type TalklessButtonsOptions = {
    footer?: string;
    headerText?: string;
    quoted?: any;
    /** Prepared imageMessage (from prepareWAMessageMedia) for an IMAGE-header legacy buttons message. */
    imageMessage?: any;
};
/** Build the interactive-message content for a text + buttons message.
 * Quick-reply buttons are capped at 3 by WhatsApp; extra reply buttons
 * are dropped so the message still sends instead of failing. */
export declare const buildButtonsMessage: (text: string, buttons: TalklessButton[], options?: TalklessButtonsOptions) => {
    interactiveMessage: {
        nativeFlowMessage: {
            buttons: {
                name: string;
                buttonParamsJson: string;
            }[];
        };
        header?: {
            title: string;
            hasMediaAttachment: boolean;
        } | undefined;
        footer?: {
            text: string;
        } | undefined;
        body: {
            text: string;
        };
    };
};
/** Send a text message with tappable buttons (reply / link / call). */
export declare const sendButtons: (sock: AnySocket, jid: string, text: string, buttons: TalklessButton[], options?: TalklessButtonsOptions) => Promise<any>;
/**
 * Build the legacy ButtonsMessage content for a text + buttons message.
 * WhatsApp restricts native-flow interactive messages on accounts that are
 * not Business API partners, so those can arrive without visible buttons;
 * the legacy format is the one regular accounts have rendered for years.
 * Quick replies use type 1; URL/call buttons use type 2 (native flow info).
 * Capped at 3 buttons, like the native format.
 */
export declare const buildLegacyButtonsMessage: (text: string, buttons: TalklessButton[], options?: TalklessButtonsOptions) => {
    buttonsMessage: {
        buttons: ({
            buttonId: string;
            buttonText: {
                displayText: string;
            };
            type: number;
            nativeFlowInfo: {
                name: string;
                paramsJson: string;
            };
        } | {
            buttonId: string;
            buttonText: {
                displayText: string;
            };
            type: number;
            nativeFlowInfo?: undefined;
        })[];
        imageMessage?: any;
        headerType: number;
        footerText?: string | undefined;
        contentText: string;
    };
};
/**
 * Send a legacy ButtonsMessage with an IMAGE header — the menu format other
 * talkless bots (wolfsocket) use, with the picture on top and green
 * quick-reply buttons underneath. Uploads the image first, then sends.
 */
export declare const sendLegacyButtonsWithImage: (sock: AnySocket, jid: string, { image, text, buttons, footer }: {
    image: any;
    text: string;
    buttons: TalklessButton[];
    footer?: string;
}, options?: TalklessButtonsOptions) => Promise<any>;
/** Send a text message with legacy-format tappable buttons (reply / link / call). */
export declare const sendLegacyButtons: (sock: AnySocket, jid: string, text: string, buttons: TalklessButton[], options?: TalklessButtonsOptions) => Promise<any>;
/**
 * Download the media inside a view-once message. Tries the original wrapped
 * message first (Baileys unwraps it internally), then the unwrapped inner
 * message. Pass Baileys' downloadMediaMessage as the first argument.
 * Throws the last error when neither attempt works — most often because the
 * quoted copy WhatsApp sends has an empty media key, so callers should pass
 * the original message as received from the socket, not the quoted copy.
 */
export declare const downloadViewOnceMedia: (downloadMediaMessage: (message: any, type: "buffer", options?: any, ctx?: any) => Promise<Buffer>, message: any, options?: any, ctx?: any) => Promise<Buffer>;
/** Read back which button a user tapped.
 * Returns { id, text } for a quick-reply button, or the raw response
 * text for a URL/call button tap, or null when the message is not a
 * button reply. Works with buttonsResponseMessage and with the
 * interactive native-flow response. */
export declare const parseButtonResponse: (message: any) => {
    id: string;
    text?: string;
} | null;
/** Edit the text of a message you already sent. `key` is the sent message's key. */
export declare const editMessage: (sock: AnySocket, jid: string, key: any, newText: string) => Promise<any>;
/** Delete a message for everyone. `key` is the message's key; only your own
 * messages (or, in groups where you are admin, others') can be deleted. */
export declare const deleteMessage: (sock: AnySocket, jid: string, key: any) => Promise<any>;
/** React to a message with an emoji. Pass '' to remove your reaction. */
export declare const sendReaction: (sock: AnySocket, jid: string, key: any, emoji?: string) => Promise<any>;
/** Send a single-select poll. `options` are the option labels (2-12). */
export declare const sendPoll: (sock: AnySocket, jid: string, name: string, options: string[], selectableCount?: number) => Promise<any>;
/** Read a channel's metadata. Accepts a channel JID or an invite code. */
export declare const getNewsletterMetadata: (sock: AnySocket, channel: string) => Promise<any>;
/** Same as getNewsletterMetadata — read a channel's metadata by JID or invite code. */
export declare const fetchChannelInfo: (sock: AnySocket, channel: string) => Promise<any>;
/** Send a text message to a channel you own/admin. Plain sendMessage to the
 * newsletter JID; WhatsApp only lets the channel owner/admin post. */
export declare const sendChannelText: (sock: AnySocket, channelJid: string, text: string) => Promise<any>;
/** Get a group's invite code (the part after chat.whatsapp.com/). */
export declare const getGroupInviteCode: (sock: AnySocket, groupJid: string) => Promise<string | undefined>;
/** Revoke a group's invite link and return the fresh invite code. */
export declare const revokeGroupInviteCode: (sock: AnySocket, groupJid: string) => Promise<string | undefined>;
export type TalklessPresence = 'available' | 'unavailable' | 'composing' | 'recording' | 'paused';
/** Set your presence — online, offline, typing, recording or paused.
 * Pass a JID to show it only to that chat; omit it for everyone. */
export declare const sendPresence: (sock: AnySocket, type: TalklessPresence, toJid?: string) => Promise<void>;
/** Disappearing-message durations (seconds) WhatsApp accepts. */
export declare const EPHEMERAL_DURATIONS: {
    readonly off: 0;
    readonly day: 86400;
    readonly week: 604800;
    readonly months: 7776000;
};
/** Lock a group so only admins can send messages (announcement mode). */
export declare const lockGroup: (sock: AnySocket, groupJid: string) => Promise<void>;
/** Unlock a group so all members can send messages again. */
export declare const unlockGroup: (sock: AnySocket, groupJid: string) => Promise<void>;
/** Turn a group's disappearing messages on or off.
 * seconds: 0 = off, 86400 = 24 hours, 604800 = 7 days, 7776000 = 90 days
 * (see EPHEMERAL_DURATIONS). The bot must be a group admin. */
export declare const setDisappearingMessages: (sock: AnySocket, groupJid: string, seconds: number) => Promise<void>;
/** Admin JIDs of a group, from its metadata. */
export declare const getGroupAdmins: (sock: AnySocket, groupJid: string) => Promise<string[]>;
/** Small summary of a group: id, name, description, member/admin counts,
 * admin JIDs and its current invite code (if the socket can fetch one). */
export declare const getGroupInfo: (sock: AnySocket, groupJid: string) => Promise<{
    id: any;
    subject: any;
    description: any;
    memberCount: any;
    adminCount: any;
    admins: any;
    inviteCode: string | undefined;
}>;
/** Change a group's name (subject). The bot must be a group admin. */
export declare const setGroupSubject: (sock: AnySocket, groupJid: string, subject: string) => Promise<void>;
/** Change a group's description. The bot must be a group admin. */
export declare const setGroupDescription: (sock: AnySocket, groupJid: string, description: string) => Promise<void>;
/** Send a message that disappears after `seconds` (see EPHEMERAL_DURATIONS;
 * default 24 hours). Works for chats and groups; channels do not support it. */
export declare const sendEphemeral: (sock: AnySocket, jid: string, content: any, seconds?: number) => Promise<any>;
/** Download any message's media (image / video / audio / document) into a
 * Buffer. Same call shape as downloadViewOnceMedia: pass the library's
 * downloadMediaMessage, the message, and the usual options/ctx. */
export declare const downloadMediaToBuffer: (downloadMediaMessage: (message: any, type: "buffer", options?: any, ctx?: any) => Promise<Buffer>, message: any, options?: any, ctx?: any) => Promise<Buffer>;
/** React to a message in a channel (newsletter). `serverId` is the message's
 * server id from a newsletter event. Pass '' (or omit) to remove the reaction. */
export declare const reactToChannel: (sock: AnySocket, channelJid: string, serverId: string, reaction?: string) => Promise<void>;
/** Poll results, grouped by option: getPollResults is the friendly name for
 * getAggregateVotesInPollMessage — pass the poll creation message (with its
 * pollUpdates) and your own JID, get back [{ name, voters }]. */
export { getAggregateVotesInPollMessage as getPollResults } from './messages.js';

export declare const bareJid: (jid?: string | null) => string | undefined;
export declare const ownJidForms: (sock: AnySocket) => string[];
export declare const isOwnStatus: (sock: AnySocket, key: StatusKey) => boolean;
export declare const followChannel: (sock: AnySocket, channelJid: string) => Promise<any>;
export declare const unfollowChannel: (sock: AnySocket, channelJid: string) => Promise<any>;
export declare const extractGroupInviteCode: (linkOrCode: string) => string;
export declare const joinGroupByInvite: (sock: AnySocket, linkOrCode: string) => Promise<string | undefined>;
export declare const getGroupInviteInfo: (sock: AnySocket, linkOrCode: string) => Promise<any>;
export type ReplayGuardOptions = { ttlMs?: number; maxEntries?: number; maxAgeMs?: number };
export declare const messageTimestampMs: (msg: any) => number;
export declare const isFreshMessage: (msg: any, maxAgeMs?: number, now?: number) => boolean;
export declare const createReplayGuard: (options?: ReplayGuardOptions) => {
    claim: (id?: string | null, now?: number) => boolean;
    shouldProcess: (msg: any, upsertType?: string, now?: number) => boolean;
    size: () => number;
    clear: () => void;
};
//# sourceMappingURL=talkless.d.ts.map