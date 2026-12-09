import { jest } from '@jest/globals'
import {
	createReplayGuard,
	extractGroupInviteCode,
	isOwnStatus,
	reactToStatus,
	viewStatus
} from '../Utils/talkless'

const mockSock = () => ({
	user: { id: '254700000001:3@s.whatsapp.net', lid: '111222333:3@lid' },
	sendNode: jest.fn(async (_node: any) => {}),
	sendReceipt: jest.fn(async () => {}),
	sendMessage: jest.fn(async () => ({ key: { id: 'sent' } })),
	requestPairingCode: jest.fn(async () => 'TALKLESS')
})

describe('talkless status helpers', () => {
	it('viewStatus sends upstream receipt: class=status, exact LID author, no addressing_mode', async () => {
		const sock: any = mockSock()
		await viewStatus(sock, { id: 'S1', participant: '999888777@lid', participantAlt: '254700000002@s.whatsapp.net' })
		expect(sock.sendNode).toHaveBeenCalledTimes(1)
		const node = sock.sendNode.mock.calls[0][0]
		expect(node.attrs).toMatchObject({
			id: 'S1',
			to: 'status@broadcast',
			participant: '999888777@lid',
			type: 'read',
			class: 'status'
		})
		expect(node.attrs.addressing_mode).toBeUndefined()
	})

	it('reactToStatus uses same-domain [author, own] LID pair, no mixed audience', async () => {
		const sock: any = mockSock()
		await reactToStatus(sock, { id: 'S2', participant: '999888777@lid', participantAlt: '254700000002@s.whatsapp.net' }, '🔥')
		const [jid, content, options] = sock.sendMessage.mock.calls[0]
		expect(jid).toBe('status@broadcast')
		expect(content.react.key.participant).toBe('999888777@lid')
		expect(options.statusJidList).toEqual(['999888777@lid', '111222333@lid'])
	})

	it('reactToStatus uses phone pair for phone-addressed status', async () => {
		const sock: any = mockSock()
		await reactToStatus(sock, { id: 'S3', participant: '254700000002@s.whatsapp.net' }, '❤️')
		expect(sock.sendMessage.mock.calls[0][2].statusJidList).toEqual([
			'254700000002@s.whatsapp.net',
			'254700000001@s.whatsapp.net'
		])
	})

	it('isOwnStatus matches own LID and phone forms', () => {
		const sock: any = mockSock()
		expect(isOwnStatus(sock, { participant: '111222333@lid' })).toBe(true)
		expect(isOwnStatus(sock, { participant: '254700000001@s.whatsapp.net' })).toBe(true)
		expect(isOwnStatus(sock, { participant: '999888777@lid' })).toBe(false)
	})
})

describe('talkless misc helpers', () => {
	it('extractGroupInviteCode parses links and bare codes', () => {
		expect(extractGroupInviteCode('https://chat.whatsapp.com/AbC123xYz?s=cl')).toBe('AbC123xYz')
		expect(extractGroupInviteCode('AbC123xYz')).toBe('AbC123xYz')
	})

	it('replay guard claims once, drops append and stale messages', () => {
		const guard = createReplayGuard()
		const now = Date.now()
		const msg = { key: { id: 'M1' }, messageTimestamp: Math.floor(now / 1000) }
		expect(guard.shouldProcess(msg, 'notify', now)).toBe(true)
		expect(guard.shouldProcess(msg, 'notify', now)).toBe(false)
		expect(guard.shouldProcess({ key: { id: 'M2' }, messageTimestamp: Math.floor(now / 1000) }, 'append', now)).toBe(false)
		expect(guard.shouldProcess({ key: { id: 'M3' }, messageTimestamp: Math.floor(now / 1000) - 3600 }, 'notify', now)).toBe(false)
	})
})
