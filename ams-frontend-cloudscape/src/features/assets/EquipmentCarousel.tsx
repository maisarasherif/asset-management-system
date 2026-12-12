import { Button, Header } from "@cloudscape-design/components";
import { useEffect, useRef, useState, type ReactNode } from "react";

export function EquipmentCarousel({ title, label, counter, layout, actions, children, itemCount }: {
  title: string;
  label: string;
  counter?: string;
  layout: "types" | "assets";
  actions?: ReactNode;
  children?: ReactNode;
  itemCount: number;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ canGoBack: false, canGoForward: false });

  useEffect(() => {
    const track = rail.current;
    if (!track) return;
    const measure = () => {
      const canGoBack = track.scrollLeft > 2;
      const canGoForward = track.scrollLeft < track.scrollWidth - track.clientWidth - 2;
      setEdges((current) => current.canGoBack === canGoBack && current.canGoForward === canGoForward
        ? current : { canGoBack, canGoForward });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    measure();
    track.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      track.removeEventListener("scroll", measure);
    };
  }, [itemCount]);

  function advance(direction: number) {
    const track = rail.current;
    const first = track?.firstElementChild;
    if (!track || !first) return;
    const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
    track.scrollBy({ left: direction * (first.getBoundingClientRect().width + gap) });
  }

  return <section className="equipment-showcase__section" aria-label={label} aria-roledescription="carousel">
    <Header variant="h2" counter={counter} actions={
      <div className="equipment-showcase__actions">
        {actions}
        {(edges.canGoBack || edges.canGoForward) && <div className="equipment-showcase__arrows">
          <Button iconName="angle-left" ariaLabel={"Previous " + label.toLowerCase()} disabled={!edges.canGoBack}
            disabledReason="At the start of the list" onClick={() => advance(-1)} />
          <Button iconName="angle-right" ariaLabel={"Next " + label.toLowerCase()} disabled={!edges.canGoForward}
            disabledReason="At the end of the loaded list" onClick={() => advance(1)} />
        </div>}
      </div>
    }>{title}</Header>
    <div ref={rail} className={"equipment-showcase__rail equipment-showcase__rail--" + layout}>
      {children}
    </div>
  </section>;
}
