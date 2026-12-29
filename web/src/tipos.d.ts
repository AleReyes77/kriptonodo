import "react";

declare module "react" {
  interface CSSProperties {
    [propia: `--${string}`]: string | number | undefined;
  }
}
