/** The default theme, with `<Diagram name="…" />`: the diagram saved in `examples/out/`, drawn live. */
import DefaultTheme from 'vitepress/theme';
import type { MarinerMap, View } from 'mariner-js';
import { defineComponent, h, onBeforeUnmount, onMounted, ref } from 'vue';
import './custom.css';

const sources = import.meta.glob<string>('../../examples/out/*.mariner', { query: '?raw', import: 'default', eager: true });

/** The camera a diagram opens at: the one its header saves, or else zoomed out if need be to show it all. */
const openingCamera = ({ header, nodes }: MarinerMap, { clientWidth, clientHeight }: HTMLElement) => {
  if (header?.camera) return header.camera;
  const across = (from: 'x' | 'y' | 'z', size: 'width' | 'depth' | 'height') =>
    Math.max(...nodes.map((node) => node.position[from] + node.size[size])) -
    Math.min(...nodes.map((node) => node.position[from]));
  // The ground seen corner on, in units of 8 px, with room for labels and for links round the outside.
  const tilt = Math.atan(Math.SQRT1_2);
  const wide = (across('x', 'width') + across('y', 'depth')) * Math.SQRT1_2;
  const high = wide * Math.sin(tilt) + across('z', 'height') * Math.cos(tilt);
  const fits = (0.9 / 8) * Math.min(clientWidth / wide, clientHeight / high);
  return { panX: 0, panY: 0, zoom: fits > 0 ? Math.min(1, fits) : 1, yaw: 0 };
};

const Diagram = defineComponent({
  props: { name: { type: String, required: true }, label: { type: String, required: true } },
  setup(props) {
    const element = ref<HTMLElement>();
    let view: View | undefined;
    let gone = false;
    onMounted(async () => {
      // Only in the browser: the page is also built without one.
      const { parse, render } = await import('mariner-js');
      const map = await parse(sources[`../../examples/out/${props.name}.mariner`]!);
      if (gone) return;
      view = await render(map, element.value!, { labels: true });
      if (gone) view?.dispose();
      else view?.setCamera(openingCamera(map, element.value!));
    });
    onBeforeUnmount(() => {
      gone = true;
      view?.dispose();
    });
    return () => h('div', { ref: element, class: 'diagram', role: 'group', 'aria-label': props.label });
  },
});

export default {
  extends: DefaultTheme,
  enhanceApp: ({ app }) => void app.component('Diagram', Diagram),
} satisfies typeof DefaultTheme;
