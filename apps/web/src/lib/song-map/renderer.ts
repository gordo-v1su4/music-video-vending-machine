/// <reference types="@webgpu/types" />
// Draws a SongMapScene with WebGPU, or with Canvas 2D where WebGPU is missing or fails.
// Static layers are uploaded once per scene; each frame writes one small uniform and the playhead instances.
import shader from './song-map.wgsl?raw';
import { FLOATS, MODE, strideFor, type Layer, type SongMapScene } from './scene';

export type FrameState = {
  viewStartMs: number;
  spanMs: number;
  /** Played region and current section, drawn under the waveform. */
  under: Float32Array<ArrayBuffer>;
  /** Playhead, drawn over everything. */
  over: Float32Array<ArrayBuffer>;
};
export type RendererKind = 'webgpu' | 'canvas2d';
export interface SongMapRenderer {
  kind: RendererKind;
  setScene(scene: SongMapScene): void;
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  draw(frame: FrameState): void;
  destroy(): void;
}

const BYTES = FLOATS * 4;

// One GPU device for every song map on the page (the Story map and the player bar's overview).
let sharedDevice: Promise<GPUDevice | null> | null = null;
function gpuDevice(): Promise<GPUDevice | null> {
  sharedDevice ??= (async () => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'low-power' });
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    void device.lost.then(() => { sharedDevice = null; });
    return device;
  })().catch(() => { sharedDevice = null; return null; });
  return sharedDevice;
}
const MAX_DYNAMIC = 16;

/** Layers to draw this frame, in order, with the per-frame layers swapped in. */
function visibleLayers(scene: SongMapScene, frame: FrameState): Layer[] {
  const stride = strideFor(scene, frame.spanMs);
  return scene.layers
    .filter((layer) => layer.stride === undefined || layer.stride === stride)
    .map((layer) => (layer.name === 'under' ? { ...layer, instances: frame.under } : layer.name === 'over' ? { ...layer, instances: frame.over } : layer));
}

export async function createRenderer(canvas: HTMLCanvasElement, prefer: RendererKind = 'webgpu', onLost?: () => void): Promise<SongMapRenderer> {
  if (prefer === 'webgpu' && typeof navigator !== 'undefined' && 'gpu' in navigator) {
    try {
      const gpu = await WebGpuRenderer.create(canvas, onLost);
      if (gpu) return gpu;
    } catch (error) {
      console.warn('Song map: WebGPU unavailable, drawing with Canvas 2D.', error);
    }
  }
  return new Canvas2dRenderer(canvas);
}

class WebGpuRenderer implements SongMapRenderer {
  kind = 'webgpu' as const;
  private scene: SongMapScene | null = null;
  private buffers = new Map<Layer, { buffer: GPUBuffer; count: number }>();
  private dynamic: GPUBuffer;
  private uniform: GPUBuffer;
  private bindGroup: GPUBindGroup;
  private size = { width: 1, height: 1, dpr: 1 };
  private destroyed = false;

  static async create(canvas: HTMLCanvasElement, onLost?: () => void) {
    const device = await gpuDevice();
    if (!device) return null;
    const context = canvas.getContext('webgpu');
    if (!context) return null;
    const renderer = new WebGpuRenderer(canvas, device, context);
    void device.lost.then(() => {
      if (!renderer.destroyed) onLost?.();
    });
    return renderer;
  }

  private rectPipeline: GPURenderPipeline;
  private segmentPipeline: GPURenderPipeline;
  private format: GPUTextureFormat;

  private constructor(
    private canvas: HTMLCanvasElement,
    private device: GPUDevice,
    private context: GPUCanvasContext,
  ) {
    this.format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format: this.format, alphaMode: 'premultiplied' });
    const module = device.createShaderModule({ code: shader });
    const layout = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } }],
    });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const instanceLayout: GPUVertexBufferLayout = {
      arrayStride: BYTES,
      stepMode: 'instance',
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x4' },
        { shaderLocation: 1, offset: 16, format: 'float32x4' },
        { shaderLocation: 2, offset: 32, format: 'float32x4' },
      ],
    };
    const blend: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    };
    const pipeline = (entryPoint: string) =>
      device.createRenderPipeline({
        layout: pipelineLayout,
        vertex: { module, entryPoint, buffers: [instanceLayout] },
        fragment: { module, entryPoint: 'fs_main', targets: [{ format: this.format, blend }] },
        primitive: { topology: 'triangle-list' },
      });
    this.rectPipeline = pipeline('vs_rect');
    this.segmentPipeline = pipeline('vs_segment');
    this.uniform = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.dynamic = device.createBuffer({ size: MAX_DYNAMIC * 2 * BYTES, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.bindGroup = device.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: this.uniform } }] });
  }

  setScene(scene: SongMapScene) {
    for (const { buffer } of this.buffers.values()) buffer.destroy();
    this.buffers.clear();
    this.scene = scene;
    for (const layer of scene.layers) {
      if (!layer.instances.length) continue;
      const buffer = this.device.createBuffer({ size: layer.instances.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      this.device.queue.writeBuffer(buffer, 0, layer.instances);
      this.buffers.set(layer, { buffer, count: layer.instances.length / FLOATS });
    }
  }

  resize(cssWidth: number, cssHeight: number, dpr: number) {
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.size = { width, height, dpr };
  }

  draw(frame: FrameState) {
    const scene = this.scene;
    if (!scene || this.destroyed) return;
    const { width, height, dpr } = this.size;
    this.device.queue.writeBuffer(this.uniform, 0, new Float32Array([frame.viewStartMs, Math.max(1, frame.spanMs), width, height, dpr, 0, 0, 0]));
    const under = frame.under.subarray(0, MAX_DYNAMIC * FLOATS);
    const over = frame.over.subarray(0, MAX_DYNAMIC * FLOATS);
    this.device.queue.writeBuffer(this.dynamic, 0, under);
    this.device.queue.writeBuffer(this.dynamic, MAX_DYNAMIC * BYTES, over);

    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: this.context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
    });
    pass.setBindGroup(0, this.bindGroup);
    const stride = strideFor(scene, frame.spanMs);
    for (const layer of scene.layers) {
      if (layer.stride !== undefined && layer.stride !== stride) continue;
      pass.setPipeline(layer.kind === 'segment' ? this.segmentPipeline : this.rectPipeline);
      if (layer.name === 'under' || layer.name === 'over') {
        const count = (layer.name === 'under' ? under : over).length / FLOATS;
        if (!count) continue;
        pass.setVertexBuffer(0, this.dynamic, layer.name === 'under' ? 0 : MAX_DYNAMIC * BYTES);
        pass.draw(6, count);
        continue;
      }
      const entry = this.buffers.get(layer);
      if (!entry) continue;
      pass.setVertexBuffer(0, entry.buffer);
      pass.draw(6, entry.count);
    }
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  destroy() {
    this.destroyed = true;
    for (const { buffer } of this.buffers.values()) buffer.destroy();
    this.buffers.clear();
    this.uniform.destroy();
    this.dynamic.destroy();
    this.context.unconfigure();
    // The device is shared by every song map, so it stays open.
  }
}

/** The same drawing with the 2D canvas API, for browsers without WebGPU. */
class Canvas2dRenderer implements SongMapRenderer {
  kind = 'canvas2d' as const;
  private scene: SongMapScene | null = null;
  private ctx: CanvasRenderingContext2D | null;
  private size = { width: 1, height: 1, dpr: 1 };
  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d');
  }
  setScene(scene: SongMapScene) {
    this.scene = scene;
  }
  resize(cssWidth: number, cssHeight: number, dpr: number) {
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.size = { width, height, dpr };
  }
  draw(frame: FrameState) {
    const ctx = this.ctx;
    const scene = this.scene;
    if (!ctx || !scene) return;
    const { width, height, dpr } = this.size;
    const span = Math.max(1, frame.spanMs);
    const x = (ms: number) => ((ms - frame.viewStartMs) / span) * width;
    const y = (units: number) => (units / 100) * height;
    const line = ctx.createLinearGradient(0, y(90), 0, y(10));
    line.addColorStop(0, '#6366f1');
    line.addColorStop(0.55, '#a78bfa');
    line.addColorStop(1, '#f0abfc');
    const fill = ctx.createLinearGradient(0, y(90), 0, y(10));
    fill.addColorStop(0, 'rgb(99 102 241 / 0.02)');
    fill.addColorStop(0.55, 'rgb(167 139 250 / 0.2)');
    fill.addColorStop(1, 'rgb(240 171 252 / 0.42)');
    ctx.clearRect(0, 0, width, height);
    const color = (d: Float32Array, o: number) => `rgb(${d[o + 8] * 255} ${d[o + 9] * 255} ${d[o + 10] * 255} / ${d[o + 11]})`;
    for (const layer of visibleLayers(scene, frame)) {
      const d = layer.instances;
      if (layer.kind === 'segment') {
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        for (let o = 0; o < d.length; o += FLOATS) {
          const xa = x(d[o]), xb = x(d[o + 2]);
          if (Math.max(xa, xb) < -8 || Math.min(xa, xb) > width + 8) continue;
          const gradient = d[o + 5] === MODE.gradientLine;
          ctx.globalAlpha = gradient ? d[o + 11] : 1;
          ctx.strokeStyle = gradient ? line : color(d, o);
          ctx.lineWidth = d[o + 4] * dpr;
          ctx.beginPath();
          ctx.moveTo(xa, y(d[o + 1]));
          ctx.lineTo(xb, y(d[o + 3]));
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        continue;
      }
      let area: { bottom: number } | null = null;
      let areaEnd = 0;
      const closeArea = () => {
        if (!area) return;
        ctx.lineTo(areaEnd, area.bottom);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        area = null;
      };
      for (let o = 0; o < d.length; o += FLOATS) {
        let x0 = x(d[o]), x1 = x(d[o + 1]);
        if (x1 < -8 || x0 > width + 8) continue;
        const minW = d[o + 4] * dpr;
        if (x1 - x0 < minW) {
          const mid = (x0 + x1) / 2;
          x0 = mid - minW / 2;
          x1 = mid + minW / 2;
        }
        const y0 = y(d[o + 2]), y1 = y(d[o + 3]);
        const mode = d[o + 5];
        if (mode !== MODE.gradientFill) closeArea();
        if (mode === MODE.ramp) {
          ctx.fillStyle = color(d, o);
          ctx.beginPath();
          ctx.moveTo(x0, y1);
          ctx.lineTo(x1, y1);
          ctx.lineTo(x1, y0);
          ctx.closePath();
          ctx.fill();
          continue;
        }
        if (mode === MODE.gradientFill) {
          // Consecutive fill columns join into one shape under the energy line, so no seams show between them.
          if (!area) {
            area = { bottom: y1 };
            ctx.beginPath();
            ctx.moveTo(x0, y1);
            ctx.lineTo(x0, y(d[o + 6]));
          }
          ctx.lineTo(x1, y(d[o + 7]));
          areaEnd = x1;
          continue;
        }
        ctx.fillStyle = color(d, o);
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
      closeArea();
    }
  }
  destroy() {
    this.scene = null;
  }
}
