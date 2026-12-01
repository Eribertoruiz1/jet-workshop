/**
 * The renderer. The only module of the flight page that touches the GPU
 * (brief 008): everything else builds plain data or scene objects.
 *
 * three.js `WebGLRenderer` on WebGL 2 (decision 0007). Swapping it for
 * `WebGPURenderer` later means rewriting this file.
 *
 * The scene is drawn into a floating-point target and then written to the
 * canvas by one output pass:
 * - colour in 16-bit floats, so the sun on polished metal and the sky near the
 *   horizon keep their range until the tone curve;
 * - depth in 32-bit floats with the depth range reversed (near plane at 1,
 *   far at 0). A near plane of half a metre and a horizon beyond 150 km do
 *   not fit a 24-bit depth buffer; reversed floating-point depth spreads the
 *   precision evenly over that range (three.js manual, "reversed depth
 *   buffer"; needs the EXT_clip_control extension). Without the extension the
 *   renderer falls back to the ordinary depth buffer and says so;
 * - four samples per pixel, resolved before the output pass.
 * The output pass applies the tone curve (AgX, which keeps hues as they
 * brighten: the sun on metal goes to white, not to yellow), a little more
 * contrast and colour on top of it, and the sRGB transfer; and it adds a
 * fixed half-bit dither so the sky does not band in 8 bits.
 */

import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  NeutralToneMapping,
  DepthTexture,
  FloatType,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  NoToneMapping,
  OrthographicCamera,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  WebGLRenderTarget,
  WebGLRenderer,
  type Camera,
} from "three";

/** Layer of what is drawn after the solid scene and the clouds: what can be seen through, and the clouds' own overlay. */
export const OVER_LAYER = 2;

/** What is done between the solid scene and what is drawn over it. */
export interface Between {
  /** The depth of the solid scene, resolved, and whether its range is reversed */
  run(renderer: WebGLRenderer, depth: DepthTexture, reversed: boolean): void;
}

export type DepthMode = "reversed" | "standard";
/** Contrast and saturation on top of AgX: the curve alone is flat. Set by eye, starting from what Blender calls the "Punchy" look of AgX. */
// UNVERIFIED: the two figures of Blender's look were written from memory; here they are only a starting point.
export const AGX_LOOK = [1.35, 1.4] as const;
/** The tone curve of the output pass. */
export type ToneCurve = "agx" | "aces" | "neutral";

export interface GfxOptions {
  /** Depth buffer: reversed floating point (the default) or the ordinary one, kept to compare them. */
  readonly depth?: DepthMode;
  /** Keep the drawn frame readable after it is shown (photo mode reads it back). */
  readonly preserve?: boolean;
  readonly tone?: ToneCurve;
  /** Contrast (a power) and saturation applied after the tone curve. */
  readonly look?: readonly [number, number];
  /** Largest device pixel ratio drawn. */
  readonly maxPixelRatio?: number;
}

export interface GfxInfo {
  /** UNMASKED_RENDERER_WEBGL, or the masked name where the browser hides it */
  readonly renderer: string;
  readonly vendor: string;
  readonly depth: DepthMode;
  readonly depthBits: string;
  readonly samples: number;
  readonly maxAnisotropy: number;
  readonly colourBuffer: string;
}

export interface FrameStats {
  readonly calls: number;
  readonly triangles: number;
  readonly geometries: number;
  readonly textures: number;
  readonly programs: number;
}

export interface Gfx {
  readonly renderer: WebGLRenderer;
  readonly info: GfxInfo;
  /** Exposure of the tone curve; the scene is lit in physical proportions and this places it on screen. */
  exposure: number;
  /** Size of the drawing in CSS pixels and the device pixel ratio. */
  resize(width: number, height: number, pixelRatio: number): void;
  /** Draws one frame of a scene to the canvas. With something between, the solid scene first, then that, then the layer drawn over it. */
  draw(scene: Scene, camera: Camera, between?: Between | null): void;
  /** Makes the programs of everything in a scene, drawn or not, so that what appears later does not stop the picture. */
  compile(scene: Scene, camera: Camera): void;
  /** Counters of the last frame and of what is alive on the GPU. */
  stats(): FrameStats;
  dispose(): void;
}

let probed: boolean | null = null;

/**
 * True if this browser can create a WebGL 2 context. Asked once. The probe's canvas is not kept, so the browser frees
 * its context when it collects the canvas; losing it by hand makes Chromium write a warning to the console.
 */
export function webgl2Available(): boolean {
  probed ??= probe();
  return probed;
}

function probe(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2");
    return gl !== null;
  } catch {
    return false;
  }
}

const OUTPUT_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const OUTPUT_FRAGMENT = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 uLook; // contrast (a power) and saturation applied after the tone curve
varying vec2 vUv;

// A fixed pattern (interleaved gradient noise): the same pixel always gets the same offset.
// UNVERIFIED: the three constants were written from memory of Jimenez, "Next Generation Post Processing in Call of Duty: Advanced Warfare" (2014).
float pattern(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  gl_FragColor = vec4(texture2D(tScene, vUv).rgb, 1.0);
  #include <tonemapping_fragment>
  vec3 graded = pow(max(gl_FragColor.rgb, 0.0), vec3(uLook.x));
  gl_FragColor.rgb = clamp(mix(vec3(dot(graded, vec3(0.2126, 0.7152, 0.0722))), graded, uLook.y), 0.0, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (pattern(gl_FragCoord.xy) - 0.5) / 255.0;
}
`;

export function createGfx(canvas: HTMLCanvasElement, options: GfxOptions = {}): Gfx {
  const wanted: DepthMode = options.depth ?? "reversed";
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: options.preserve === true,
    reversedDepthBuffer: wanted === "reversed",
  });
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const depth: DepthMode = renderer.capabilities.reversedDepthBuffer ? "reversed" : "standard";
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.info.autoReset = false;
  renderer.shadowMap.enabled = false;

  const tone = options.tone === "aces" ? ACESFilmicToneMapping : options.tone === "neutral" ? NeutralToneMapping : AgXToneMapping;
  const look = options.look ?? (tone === AgXToneMapping ? AGX_LOOK : ([1, 1] as const));
  const samples = Math.min(4, renderer.capabilities.maxSamples);
  const target = new WebGLRenderTarget(4, 4, {
    type: HalfFloatType,
    colorSpace: LinearSRGBColorSpace,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: false,
    samples,
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture: new DepthTexture(4, 4, depth === "reversed" ? FloatType : UnsignedIntType),
    // The depth is read by the clouds, which are laid over the solid scene.
    resolveDepthBuffer: true,
  });

  const outputMaterial = new ShaderMaterial({
    uniforms: { tScene: { value: target.texture }, uLook: { value: new Vector2(look[0], look[1]) } },
    vertexShader: OUTPUT_VERTEX,
    fragmentShader: OUTPUT_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), outputMaterial);
  quad.frustumCulled = false;
  const outputScene = new Scene();
  outputScene.add(quad);
  const outputCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const info: GfxInfo = {
    renderer: String(debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
    vendor: String(debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)),
    depth,
    depthBits: depth === "reversed" ? "32-bit float, reversed" : "24-bit",
    samples,
    maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
    colourBuffer: "RGBA16F",
  };

  let last: FrameStats = { calls: 0, triangles: 0, geometries: 0, textures: 0, programs: 0 };
  const size = new Vector2();

  const gfx: Gfx = {
    renderer,
    info,
    exposure: 1,
    resize(width, height, pixelRatio) {
      const ratio = Math.min(options.maxPixelRatio ?? 2, Math.max(1, pixelRatio));
      renderer.setPixelRatio(ratio);
      renderer.setSize(Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height)), false);
      renderer.getDrawingBufferSize(size);
      target.setSize(size.x, size.y);
    },
    draw(scene, camera, between = null) {
      renderer.info.reset();
      renderer.toneMapping = NoToneMapping;
      renderer.setRenderTarget(target);
      // Reversed depth clears to 0 (the far plane); three sets the clear value from the state.
      renderer.clear(true, true, false);
      camera.layers.set(0);
      if (!between) {
        camera.layers.enable(OVER_LAYER);
        renderer.render(scene, camera);
      } else {
        renderer.render(scene, camera);
        between.run(renderer, target.depthTexture!, depth === "reversed");
        // The layer over it, on the same colours and the same depth. The shadows are those just drawn.
        camera.layers.set(OVER_LAYER);
        const shadows = renderer.shadowMap.autoUpdate;
        renderer.autoClear = false;
        renderer.shadowMap.autoUpdate = false;
        try {
          renderer.setRenderTarget(target);
          renderer.render(scene, camera);
        } finally {
          renderer.autoClear = true;
          renderer.shadowMap.autoUpdate = shadows;
        }
      }
      renderer.setRenderTarget(null);
      renderer.toneMapping = tone;
      renderer.toneMappingExposure = gfx.exposure;
      renderer.render(outputScene, outputCamera);
      const r = renderer.info;
      last = { calls: r.render.calls, triangles: r.render.triangles, geometries: r.memory.geometries, textures: r.memory.textures, programs: r.programs?.length ?? 0 };
    },
    compile(scene, camera) {
      renderer.toneMapping = NoToneMapping;
      renderer.setRenderTarget(target);
      renderer.compile(scene, camera);
      renderer.setRenderTarget(null);
    },
    stats: () => last,
    dispose() {
      target.depthTexture?.dispose();
      target.dispose();
      quad.geometry.dispose();
      outputMaterial.dispose();
      renderer.dispose();
    },
  };
  return gfx;
}
