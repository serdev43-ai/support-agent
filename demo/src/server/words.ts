import { terms } from '../../../server/src/kb/text.ts'

/** Words with one meaning for a shop. The full version knows them from the embedding model, the demo has only this list. */
const GROUPS = `
достав відправ надсил пересил посилк їде їдуть приїд привез пошт deliver ship parcel package courier курєр
повернен повернут поверта здати обмін back return refund exchange
кордон польщ варшав німеч берлін чех праг європ abroad poland warsaw germany berlin czech prague europe countr countries
кошту варт ціна цін гривень price cost hryvnia much
безкоштовн даром free
розби пошкодж тріснут зламан побит broken damage smash crack
оплат плат заплат pay paid
готівк отриманн cash
частинами розстрочк кредит instal credit
гроші кошти money
списал зняли зняло charged
термін строк швидко довго period
гаранті guarantee warranty
ремонт полагод repair
люстр світильник торшер chandelier lamp
вайфа wi-fi wifi мереж роутер router network
скинути скиньте скидан reset
алекс alexa siri homekit голосов voice колонк
застосун додат app
офлайн offline disconnected
вулиц надвор саду саді балкон garden outdoor outside bathroom ванн
шоурум магазин showroom store
котрої годин відкрит hours open opening
знайти адрес address
бонус бал bonus points
промокод promo coupon
парол password
скасу відмін cancel
рахунок рахунк тов єдрпоу invoice vat company
платить чий who
тепле холодне warm cold kelvin
яскрав диму dim bright
цокол e27 e14 socket
ват вт watt 60
складі складу warehouse
`.trim().split('\n').map((line) => line.split(' '))

/** They ask, but say nothing about the topic. */
const EMPTY = new Set(terms('хто скільки коли куди звідки яким якою якого чого чому робити зробити маю має мають мене себе треба потрібно потрібен потрібна хочу хотів могли можете допоможіть підкажіть скажіть будь ласка просто взагалі ваш ваша вашому вам ще вже також протягом після through much many long want need help please tell know get got take takes put possible instead there about just long last'))

/** Names of meanings where they are known, first letters of other words. */
export function meanings(text: string): string[] {
  const words = text.toLowerCase().replace(/['’ʼ]/g, '').match(/[\p{L}\p{N}]+(-fi)?/gu) ?? []
  const found = words.flatMap((word) => {
    const groups = GROUPS.flatMap((group, index) => (group.some((start) => (start.length < 4 ? word === start : word.startsWith(start))) ? [`#${index}`] : []))
    return groups.length ? groups : terms(word).filter((term) => !EMPTY.has(term))
  })
  return [...new Set(found)]
}
