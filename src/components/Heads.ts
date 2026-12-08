import { h, type FunctionalComponent } from "vue";

const Heads: FunctionalComponent<{ of: (string | [label: string, cls?: string, title?: string])[] }> = (props, { attrs }) =>
  h(
    "thead",
    h(
      "tr",
      attrs,
      props.of.map((head) => (typeof head === "string" ? h("th", head) : h("th", { class: head[1] || null, title: head[2] }, head[0]))),
    ),
  );
Heads.props = ["of"];
Heads.inheritAttrs = false;
export default Heads;
