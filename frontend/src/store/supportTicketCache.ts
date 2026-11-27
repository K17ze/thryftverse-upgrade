/** Replace a canonical ticket while retaining every unrelated cached ticket. */
export function upsertSupportTicket<T extends { id: string }>(tickets: T[], updated: T): T[] {
  if (!tickets.some((ticket) => ticket.id === updated.id)) return [...tickets, updated];
  return tickets.map((ticket) => ticket.id === updated.id ? updated : ticket);
}
