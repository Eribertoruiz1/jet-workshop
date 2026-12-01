import { useEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import type { Stage } from "./stage.ts";

/**
 * The place in the page where the scene's canvas goes. The canvas is one for
 * the whole page and moves here while this is mounted; its size follows this
 * box.
 */
export function SceneSlot({
  stage,
  canvas,
  label,
  onSize,
  children,
  ...rest
}: { stage: Stage; canvas: HTMLCanvasElement; label: string; onSize: (width: number, height: number) => void; children?: ReactNode } & Omit<HTMLAttributes<HTMLDivElement>, "children">) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onSizeRef = useRef(onSize);
  onSizeRef.current = onSize;
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.prepend(canvas);
    const fit = (): void => {
      const r = host.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      stage.resize(r.width, r.height, window.devicePixelRatio || 1);
      onSizeRef.current(r.width, r.height);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(host);
    return () => {
      observer.disconnect();
      if (canvas.parentElement === host) host.removeChild(canvas);
    };
  }, [stage, canvas]);
  useEffect(() => {
    canvas.setAttribute("aria-label", label);
  }, [canvas, label]);
  return (
    <div ref={hostRef} {...rest}>
      {children}
    </div>
  );
}
