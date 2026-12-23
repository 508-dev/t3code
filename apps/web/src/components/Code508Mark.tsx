import type { ComponentProps } from "react";

export function Code508Mark(props: Omit<ComponentProps<"span">, "children">) {
  return (
    <span {...props}>
      {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
      {"508"}
    </span>
  );
}
