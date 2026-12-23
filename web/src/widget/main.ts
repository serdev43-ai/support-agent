import { defineCustomElement } from 'vue'
import SupportChat from './SupportChat.ce.vue'

/**
 * <script src="https://support.example.com/widget.js" data-lang="en" defer></script>
 * The chat lives in a shadow root, so styles of the site and of the chat do not mix.
 */
const script = document.currentScript as HTMLScriptElement | null
customElements.define('support-chat', defineCustomElement(SupportChat))

function add() {
  if (document.querySelector('support-chat')) return
  const chat = document.createElement('support-chat')
  if (script) chat.setAttribute('api', new URL(script.src).origin)
  const language = () => chat.setAttribute('lang', script?.dataset.lang ?? document.documentElement.lang ?? 'uk')
  language()
  new MutationObserver(language).observe(document.documentElement, { attributeFilter: ['lang'] })
  document.body.append(chat)
}
if (document.body) add()
else addEventListener('DOMContentLoaded', add)
