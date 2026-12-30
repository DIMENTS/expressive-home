/**
 * A short sum of a text, to tell one text from another without keeping it: the same in every browser and after every
 * start. It hides nothing and proves nothing.
 */
export function textHash(text: string): string {
  let one = 0xdeadbeef;
  let two = 0x41c6ce57;
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    one = Math.imul(one ^ code, 2_654_435_761);
    two = Math.imul(two ^ code, 1_597_334_677);
  }
  // once more through each other, so that the last letters count for as much as the first
  const mixed = (a: number, b: number): number => Math.imul(a ^ (a >>> 16), 2_246_822_507) ^ Math.imul(b ^ (b >>> 13), 3_266_489_909);
  one = mixed(one, two);
  two = mixed(two, one);
  // 53 bits: what a number holds exactly
  return ((two & 0x1f_ffff) * 2 ** 32 + (one >>> 0)).toString(36);
}
