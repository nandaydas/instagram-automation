import { describe, expect, it } from 'vitest'
import { serializeContactsToCsv } from '@/modules/contacts/contactsService'
import type { Contact } from '@/types/domain'

describe('Contacts CSV Export', () => {
  it('escapes commas, quotes, and newlines properly', () => {
    const contacts: Contact[] = [
      {
        id: 'c-1',
        workspace_id: 'ws-1',
        instagram_account_id: 'ig-1',
        ig_user_id: '12345',
        username: 'alex_creator',
        display_name: 'Alex "Growth" Rivera',
        profile_pic_url: null,
        email: 'alex@example.com',
        phone: '+1-555-0100',
        notes: 'Interested in pro plan, asked about API',
        custom_fields: {},
        source_automation_id: null,
        first_interaction_at: '2026-12-01T10:00:00Z',
        last_interaction_at: '2026-12-08T10:00:00Z',
        created_at: '2026-12-01T10:00:00Z',
        tags: [{ id: 't-1', workspace_id: 'ws-1', name: 'vip', color: '#000', created_at: '' }],
      },
    ]

    const csv = serializeContactsToCsv(contacts)
    const lines = csv.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain('Username,Display Name,Email')
    expect(lines[1]).toContain('"Alex ""Growth"" Rivera"')
    expect(lines[1]).toContain('"Interested in pro plan, asked about API"')
    expect(lines[1]).toContain('vip')
  })
})
