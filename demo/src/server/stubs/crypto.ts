/** Only for "is this the same document as before". Nothing in the demo is protected by it. */
export function createHash(_name: string) {
  let text = ''
  const hash = {
    update(part: string) {
      text += part
      return hash
    },
    digest() {
      let a = 0xdeadbeef
      let b = 0x41c6ce57
      for (let i = 0; i < text.length; i++) {
        a = Math.imul(a ^ text.charCodeAt(i), 2654435761)
        b = Math.imul(b ^ text.charCodeAt(i), 1597334677)
      }
      return (a >>> 0).toString(16) + (b >>> 0).toString(16) + text.length.toString(16)
    },
  }
  return hash
}
