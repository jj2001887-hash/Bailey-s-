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
};
type StatusKey = {
    id?: string | null;
    remoteJid?: string | null;
    participant?: string | null;
    participantAlt?: string | null;
    remoteJidAlt?: string | null;
};
/** Request a pairing code, trying the custom code first, then random fallback. */
export declare const requestTalklessPairingCode: (sock: AnySocket, phoneNumber: string, customCode?: string, retries?: number) => Promise<string>;
/** Mark a status as viewed, trying both author address forms (phone + LID). */
export declare const viewStatus: (sock: AnySocket, key: StatusKey) => Promise<void>;
/** React to a status, sending to both author address forms when known. */
export declare const reactToStatus: (sock: AnySocket, key: StatusKey, emoji?: string) => Promise<void>;
/** Unwrap view-once / ephemeral wrappers and return the inner message, if any. */
export declare const unwrapViewOnce: (message: any) => any;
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
export declare const getPrivacySettings: (sock: any) => Promise<any>;
/** Save a simple JSON store to a file. */
export declare const saveStoreToFile: (filePath: string, store: any) => Promise<void>;
/** Load a simple JSON store from a file. Returns null if missing. */
export declare const loadStoreFromFile: (filePath: string) => Promise<any>;
/** TALKLESS TECH WhatsApp channel. Following is opt-in only: the bot owner
 * must call followTalklessChannel(sock) themselves. Never automatic. */
export declare const TALKLESS_CHANNEL_JID = "120363426406372312@newsletter";
export declare const followTalklessChannel: (sock: any) => Promise<any>;
export {};
//# sourceMappingURL=talkless.d.ts.map