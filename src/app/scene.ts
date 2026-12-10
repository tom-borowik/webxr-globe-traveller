import type * as THREE from 'three';

/**
 * A screen of the app (globe, a city, street view). Scenes share the shell's renderer and
 * XR session; only the active one gets input, frames and the canvas.
 */
export interface AppScene {
  readonly id: string;
  /** Desktop overlay UI shown while active (the shared canvas stays in the shell). */
  readonly dom: HTMLElement;
  /** The THREE.Scene being rendered (the shell adds its fader and the XR controllers to it). */
  readonly scene: THREE.Scene;
  /** Breadcrumb title for the desktop header and the document title. */
  readonly title: string;
  /** Load what's needed before the switch (the current scene keeps showing meanwhile). */
  prepare?(onProgress?: (fraction: number) => void): Promise<void>;
  /** Become the active scene. */
  enter(): void;
  /** Stop being active. */
  leave(): void;
  /** Update and render one frame. */
  frame(dt: number, xrFrame?: XRFrame): void;
  /** Desktop pointer input on the shared canvas. */
  pointer?(e: PointerEvent | WheelEvent): void;
  /** An XR session started / ended while this scene is active. */
  xrStart?(): void;
  xrEnd?(): void;
}
