'use client'
import { inquiryMessage, whatsappUrl } from '../lib/whatsapp'
import './whatsapp.css'

export default function WhatsAppButton() {
  return <a className="whatsapp-floating" href={whatsappUrl(inquiryMessage)} target="_blank" rel="noopener noreferrer" aria-label="Consultar por WhatsApp" title="Consultar por WhatsApp">
    <svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><path d="M16 .9A15 15 0 0 0 3.1 23.6L1 31l7.6-2A15 15 0 1 0 16 .9Zm0 27.3c-2.2 0-4.3-.6-6.2-1.7l-.4-.2-4.5 1.2 1.2-4.4-.3-.4A12.3 12.3 0 1 1 16 28.2Zm6.8-9.2c-.4-.2-2.2-1.1-2.6-1.2-.3-.1-.6-.2-.8.2l-1.2 1.4c-.2.2-.4.3-.8.1-1.1-.5-2.1-1.1-2.9-1.9-.8-.7-1.4-1.5-1.9-2.4-.2-.4 0-.6.2-.8l.6-.7.4-.6c.1-.2 0-.4 0-.6l-1.2-2.8c-.3-.7-.6-.6-.8-.6h-.7c-.3 0-.6.1-.9.4-.9.9-1.4 2-1.3 3.2 0 1.9 1.4 3.8 1.6 4 .2.3 2.8 4.3 6.7 5.9.9.4 1.6.6 2.2.8.9.3 1.7.2 2.3.1.7-.1 2.2-.9 2.5-1.8.3-.9.3-1.7.2-1.8-.1-.2-.3-.3-.7-.5Z" /></svg>
  </a>
}
