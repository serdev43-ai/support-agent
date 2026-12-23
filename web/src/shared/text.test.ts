import { mount } from '@vue/test-utils'
import { expect, test } from 'vitest'
import MessageText from './MessageText.vue'
import { parts } from './text'

const source = { title: 'Доставка', url: 'http://localhost/help/delivery-uk#s2', quote: '80 грн' }

test('marks become links only when there is a source', () => {
  expect(parts('80 грн [1], [2] і [x].', [source])).toEqual([{ text: '80 грн' }, { mark: 1, source }, { text: ',' }, { text: ' [2]' }, { text: ' і [x].' }])
})

test('HTML from an answer is shown as text, a script address is not a link', () => {
  const view = mount(MessageText, { props: { text: '<img src=x onerror=alert(1)> [1]', sources: [{ ...source, url: 'javascript:alert(1)' }] } })
  expect(view.find('img').exists()).toBe(false)
  expect(view.text()).toContain('<img src=x onerror=alert(1)>')
  expect(view.findAll('a').every((link) => link.attributes('href') === undefined)).toBe(true)
})
