/**
 * What an element drew, in one line: its tags, attributes in the order of the alphabet, and text, without what the library
 * that draws it leaves behind. Of an element in it with a shadow tree of its own only the outside.
 */
export function structure(host: Element): string {
  const said = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\s+/g, ' ');
    if (!(node instanceof Element)) return '';
    const tag = node.localName;
    if (tag === 'style') return '';
    const attributes = [...node.attributes].map(({ name, value }) => ` ${name}="${value.replace(/\s+/g, ' ').trim()}"`).sort().join('');
    return `<${tag}${attributes}>${[...node.childNodes].map(said).join('')}</${tag}>`;
  };
  return [...host.shadowRoot!.childNodes].map(said).join('').replace(/> +/g, '>').replace(/ +</g, '<').trim();
}
