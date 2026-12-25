/** Draws a Source in the browser and gives its picture, for `pictures.mjs`. */
import { render } from 'mariner-js';

window.draw = async (source, width, height) => {
  // A headless page says it is hidden, which would stop Mariner's clock.
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  const element = document.createElement('div');
  element.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:${height}px`;
  document.body.append(element);
  const view = await render(source, element, { animate: true, labels: true });
  await new Promise((done) => setTimeout(done, 2500));
  const blob = await view.exportPng();
  view.dispose();
  element.remove();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};
