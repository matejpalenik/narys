import type { ReactFlowInstance } from '@xyflow/react';
import { useEffect, type RefObject } from 'react';

type PinchControls = Pick<ReactFlowInstance, 'screenToFlowPosition' | 'getZoom' | 'setViewport'>;

export function useCanvasPinch(
  surface: RefObject<HTMLElement | null>,
  graph: PinchControls | null,
  minZoom: number,
  maxZoom: number,
) {
  useEffect(() => {
    const element = surface.current;
    if (!element || !graph) return;

    function gestureBetween(first: Touch, second: Touch) {
      return {
        x: (first.clientX + second.clientX) / 2,
        y: (first.clientY + second.clientY) / 2,
        distance: Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY),
      };
    }

    let pinch:
      | {
          contacts: readonly [number, number];
          anchor: { x: number; y: number };
          distance: number;
          zoom: number;
        }
      | undefined;
    const touchesOnCanvas = (event: TouchEvent) =>
      Array.from(event.touches).filter(
        (touch) => touch.target instanceof Node && element.contains(touch.target),
      );

    function claim(event: TouchEvent) {
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    }

    const begin = (event: TouchEvent) => {
      if (pinch) {
        claim(event);
        return;
      }
      const [first, second] = touchesOnCanvas(event);
      if (!first || !second) return;
      const { x, y, distance } = gestureBetween(first, second);
      pinch = {
        contacts: [first.identifier, second.identifier],
        anchor: graph.screenToFlowPosition({ x, y }),
        distance: Math.max(distance, 1),
        zoom: graph.getZoom(),
      };
      // React Flow's draggable nodes reject viewport gestures. Take over the pinch before it reaches either drag handler.
      claim(event);
    };

    const move = (event: TouchEvent) => {
      if (!pinch) return;
      claim(event);
      const [firstId, secondId] = pinch.contacts;
      const touches = Array.from(event.touches);
      const first = touches.find((touch) => touch.identifier === firstId);
      const second = touches.find((touch) => touch.identifier === secondId);
      if (!first || !second) return;
      const { x, y, distance } = gestureBetween(first, second);
      const zoom = Math.min(maxZoom, Math.max(minZoom, (pinch.zoom * distance) / pinch.distance));
      const { left, top } = element.getBoundingClientRect();
      void graph.setViewport({
        x: x - left - pinch.anchor.x * zoom,
        y: y - top - pinch.anchor.y * zoom,
        zoom,
      });
    };

    function end(event: TouchEvent) {
      // Let React Flow release its original one-finger gesture. Keep suppressing movement until every canvas touch ends.
      if (pinch && touchesOnCanvas(event).length === 0) pinch = undefined;
    }

    const options = { capture: true, passive: false };
    element.addEventListener('touchstart', begin, options);
    element.addEventListener('touchmove', move, options);
    element.addEventListener('touchend', end, true);
    element.addEventListener('touchcancel', end, true);
    return () => {
      element.removeEventListener('touchstart', begin, options);
      element.removeEventListener('touchmove', move, options);
      element.removeEventListener('touchend', end, true);
      element.removeEventListener('touchcancel', end, true);
    };
  }, [surface, graph, minZoom, maxZoom]);
}
