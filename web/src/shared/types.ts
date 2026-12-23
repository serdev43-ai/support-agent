export type Lang = 'uk' | 'en'
export type Source = { title: string; url: string; quote: string }
export type Status = 'bot' | 'waiting' | 'operator' | 'closed'
export type Role = 'customer' | 'agent' | 'operator' | 'notice'
export type Message = { id: number; role: Role; text: string; sources: Source[]; rating: 1 | -1 | null; at: string }
