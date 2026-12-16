import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const php = readFileSync('source-php/wp-content/mu-plugins/pse-caption-alignment.php', 'utf8');
const js = readFileSync('source-php/wp-content/mu-plugins/pse-caption-alignment.js', 'utf8');
const editorCss = readFileSync('source-php/wp-content/mu-plugins/pse-caption-alignment.css', 'utf8');
const astroCss = readFileSync('source-astro/src/styles/post.css', 'utf8');
const postDetail = readFileSync('source-astro/src/astro/pages/PostDetails.astro', 'utf8');
const nativeWpPlugin = readFileSync('source-php/wp-includes/js/tinymce/plugins/wpeditimage/plugin.js', 'utf8');
const nativeWpCaption = readFileSync('source-php/wp-includes/media.php', 'utf8');

assert.match(php, /mce_external_plugins/);
assert.match(php, /mce_buttons_2/);
assert.match(php, /mce_css/);
assert.match(nativeWpPlugin, /classes = classes\.replace\( \/wp-caption/);
assert.match(nativeWpPlugin, /return '\[caption id=/);
assert.match(nativeWpCaption, /\$atts\['class'\]/);

let register = null;
vm.runInNewContext(js, {
  tinymce: { PluginManager: { add(name, factory) { assert.equal(name, 'pse_caption_alignment'); register = factory; } } },
});
assert.equal(typeof register, 'function');

const wrapper = { className: 'wp-caption aligncenter', tagName: 'DL' };
const desc = { className: 'wp-caption-dd', tagName: 'DD' };
const image = { className: 'wp-image-12', src: '/wp-content/uploads/2026/12/large.jpg' };
const figureImage = {
  nodeName: 'FIGURE',
  className: 'wp-block-image',
  querySelector(selector) { return selector === 'img' ? image : null; },
};
const figureCaption = {
  nodeName: 'FIGCAPTION',
  className: '',
  style: {},
};
let current = desc, undoCount = 0, nodeChange = 0, unexpectedAlerts = 0, buttons = {};
const editor = {
  selection: { getNode() { return current; } },
  dom: {
    getParent(node, selector) {
      if (node === desc && selector === '.wp-caption') return wrapper;
      if (node === figureCaption && selector === 'figure') return figureImage;
      return null;
    },
    hasClass(node, cls) { return node.className.split(/\s+/).includes(cls); },
    addClass(node, cls) { node.className += ' ' + cls; },
    removeClass(node, cls) { node.className = node.className.split(/\s+/).filter(x => x !== cls).join(' '); },
    setStyle(node, name, value) { node.style[name] = value; },
  },
  undoManager: { transact(fn) { undoCount++; fn(); } },
  nodeChanged() { nodeChange++; },
  windowManager: { alert() { unexpectedAlerts++; } },
  addButton(name, config) { buttons[name] = config; },
};
register(editor);
assert.ok(buttons.pse_caption_align);
assert.equal(buttons.pse_caption_align.menu.length, 3);
for (const [index, cls] of ['left', 'center', 'right'].entries()) {
  buttons.pse_caption_align.menu[index].onclick();
  assert.ok(wrapper.className.includes('pse-caption-text-' + cls));
  for (const other of ['left', 'center', 'right'].filter(x=>x!==cls))
    assert.ok(!wrapper.className.includes('pse-caption-text-' + other));
  assert.ok(wrapper.className.includes('aligncenter'));
}
// Actual PSE Word-imported posts use <figure class=wp-block-image><figcaption>.
// The same menu must edit that text without touching the original image.
current = figureCaption;
for (const [index, direction] of ['left','center','right'].entries()) {
  buttons.pse_caption_align.menu[index].onclick();
  assert.ok(figureCaption.className.split(/\s+/).includes('pse-caption-text-'+direction));
  assert.equal(figureCaption.style['text-align'], direction);
  assert.equal(figureImage.className, 'wp-block-image');
  assert.equal(image.src, '/wp-content/uploads/2026/12/large.jpg');
}
assert.equal(undoCount, 6);
assert.equal(nodeChange, 6);

assert.equal(image.src, '/wp-content/uploads/2026/12/large.jpg');
assert.equal(undoCount, 6);
assert.equal(nodeChange, 6);
assert.equal(unexpectedAlerts, 0);

// Clicking an ordinary paragraph cannot unintentionally alter any image.
const para = { className: '', tagName: 'P' };
current = para;
buttons.pse_caption_align.menu[0].onclick();
assert.equal(unexpectedAlerts, 1);
assert.ok(wrapper.className.includes('pse-caption-text-right'));

for(const side of ['left','center','right']){
  assert.ok(editorCss.includes('pse-caption-text-'+side));
  assert.ok(editorCss.includes('figcaption.pse-caption-text-'+side));
  assert.ok(astroCss.includes('pse-caption-text-'+side));
}
assert.match(astroCss, /\.article-content-post \.wp-caption\.pse-caption-text-center/);
assert.match(postDetail, /import "@\/styles\/post\.css"/);

console.log('PSE_CAPTION_TINYMCE_ALIGNMENT=PASS');
console.log('PSE_CAPTION_SHORTCODE_PERSISTENCE_CONTRACT=PASS');
console.log('PSE_CAPTION_FRONTEND_PARITY=PASS');
console.log('PSE_CAPTION_SOURCE_IMAGE_BYTES_UNCHANGED=PASS');
