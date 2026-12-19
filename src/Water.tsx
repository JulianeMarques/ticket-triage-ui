import React, { useEffect, useRef } from 'react';

type Props = { mode: 'light' | 'dark' };

export function Water({ mode }: Props) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const modeRef = useRef<'light' | 'dark'>(mode);
    modeRef.current = mode;

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const host = canvas.parentElement;
        if (!host) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        let cssW = 0;
        let cssH = 0;
        let cols = 0;
        let rows = 0;
        let cell = 4;
        let dpr = 1;
        let prev = new Float32Array(0);
        let curr = new Float32Array(0);
        let next = new Float32Array(0);
        let frameData: ImageData | null = null;
        let raf = 0;
        let lastDrop = 0;
        let lastW = 0;
        let lastH = 0;
        let plankton: { x: number; y: number; r: number; phase: number }[] = [];

        // The surface runs a discrete wave equation. WAVE_SPEED is the c^2 term:
        // 0.5 is the fastest stable step, where the ripple moves one grid cell per
        // frame. Lowering it slows how fast the ring spreads, without delaying
        // where it starts: a drop still displaces the water on the same frame.
        // WAVE_DAMPING is rebalanced with it so a ripple fades over a similar
        // distance instead of stopping short.
        const WAVE_SPEED = 0.125;
        const WAVE_DAMPING = 0.988;

        const off = document.createElement('canvas');
        const offCtx = off.getContext('2d');
        const causticLight = document.createElement('canvas');
        const causticDark = document.createElement('canvas');

        const glow = document.createElement('canvas');
        glow.width = 64;
        glow.height = 64;
        const glowCtx = glow.getContext('2d');
        if (glowCtx) {
            const g = glowCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
            g.addColorStop(0, 'rgba(180,255,244,0.95)');
            g.addColorStop(0.25, 'rgba(61,240,210,0.5)');
            g.addColorStop(1, 'rgba(61,240,210,0)');
            glowCtx.fillStyle = g;
            glowCtx.fillRect(0, 0, 64, 64);
        }

        function buildCaustics() {
            const scale = 2;
            const build = (target: HTMLCanvasElement, color: [number, number, number], gain: number) => {
                const w = cols * scale;
                const h = rows * scale;
                target.width = w;
                target.height = h;
                const targetCtx = target.getContext('2d');
                if (!targetCtx) return;
                const image = targetCtx.createImageData(w, h);
                const data = image.data;
                for (let y = 0; y < h; y++) {
                    for (let x = 0; x < w; x++) {
                        const sx = x / scale;
                        const sy = y / scale;
                        const a = Math.sin(sx * 0.105 + Math.sin(sy * 0.081) * 1.6) * Math.sin(sy * 0.092 + Math.sin(sx * 0.057) * 1.5);
                        const filament = Math.pow(Math.max(0, a), 2.6);
                        const p = (y * w + x) * 4;
                        data[p] = color[0];
                        data[p + 1] = color[1];
                        data[p + 2] = color[2];
                        data[p + 3] = Math.min(255, filament * gain);
                    }
                }
                targetCtx.putImageData(image, 0, 0);
            };
            build(causticLight, [255, 255, 255], 200);
            build(causticDark, [61, 240, 210], 195);
        }

        function setup() {
            if (!canvas || !offCtx) return;
            const rect = host!.getBoundingClientRect();
            cssW = Math.max(1, Math.round(rect.width));
            cssH = Math.max(1, Math.round(rect.height));
            dpr = Math.min(2, window.devicePixelRatio || 1);
            canvas.width = Math.round(cssW * dpr);
            canvas.height = Math.round(cssH * dpr);
            canvas.style.width = cssW + 'px';
            canvas.style.height = cssH + 'px';
            cell = 3;
            cols = Math.ceil(cssW / cell) + 2;
            rows = Math.ceil(cssH / cell) + 2;
            prev = new Float32Array(cols * rows);
            curr = new Float32Array(cols * rows);
            next = new Float32Array(cols * rows);
            off.width = cols;
            off.height = rows;
            frameData = offCtx.createImageData(cols, rows);
            buildCaustics();
            lastW = cssW;
            lastH = cssH;
            plankton = [];
            const count = Math.max(18, Math.round((cssW * cssH) / 12000));
            for (let i = 0; i < count; i++) {
                plankton.push({
                    x: Math.random() * cssW,
                    y: Math.random() * cssH,
                    r: 1 + Math.random() * 2.6,
                    phase: Math.random() * Math.PI * 2,
                });
            }
        }

        function dropLocal(lx: number, ly: number, force: number) {
            const gx = Math.round(lx / cell);
            const gy = Math.round(ly / cell);
            const radius = 2;
            for (let dy = -radius; dy <= radius; dy++) {
                for (let dx = -radius; dx <= radius; dx++) {
                    const x = gx + dx;
                    const y = gy + dy;
                    if (x <= 0 || y <= 0 || x >= cols - 1 || y >= rows - 1) continue;
                    const distance = Math.sqrt(dx * dx + dy * dy);
                    if (distance > radius) continue;
                    curr[y * cols + x] += force * (1 - distance / (radius + 1));
                }
            }
        }

        function step() {
            for (let y = 1; y < rows - 1; y++) {
                const row = y * cols;
                for (let x = 1; x < cols - 1; x++) {
                    const i = row + x;
                    const laplacian = curr[i - 1] + curr[i + 1] + curr[i - cols] + curr[i + cols] - 4 * curr[i];
                    next[i] = (2 * curr[i] - prev[i] + laplacian * WAVE_SPEED) * WAVE_DAMPING;
                }
            }
            for (let x = 0; x < cols; x++) {
                next[x] = 0;
                next[(rows - 1) * cols + x] = 0;
            }
            for (let y = 0; y < rows; y++) {
                next[y * cols] = 0;
                next[y * cols + cols - 1] = 0;
            }
            const spare = prev;
            prev = curr;
            curr = next;
            next = spare;
        }

        function render() {
            if (!ctx || !offCtx || !frameData) return;
            const data = frameData.data;
            const light = modeRef.current === 'light';

            for (let y = 0; y < rows; y++) {
                const ty = rows > 1 ? y / (rows - 1) : 0;
                for (let x = 0; x < cols; x++) {
                    const i = y * cols + x;
                    const dx = curr[i + 1] - curr[i - 1];
                    const dy = curr[i + cols] - curr[i - cols];
                    let shade = (dx + dy) * 1.35;
                    if (shade > 1) shade = 1;
                    else if (shade < -1) shade = -1;
                    const p = i * 4;
                    if (light) {
                        const depth = Math.pow(ty, 1.15);
                        let r = 186 - 118 * depth;
                        let g = 238 - 82 * depth;
                        let b = 230 - 78 * depth;
                        if (shade > 0) {
                            const k = shade * 0.6;
                            r += (255 - r) * k;
                            g += (255 - g) * k;
                            b += (255 - b) * k;
                        } else {
                            const k = -shade * 0.45;
                            r += (142 - r) * k;
                            g += (206 - g) * k;
                            b += (197 - b) * k;
                        }
                        data[p] = r;
                        data[p + 1] = g;
                        data[p + 2] = b;
                        data[p + 3] = 255;
                    } else {
                        let r = 5 + 5 * (1 - ty);
                        let g = 30 + 14 * (1 - ty);
                        let b = 42 + 16 * (1 - ty);
                        if (shade > 0) {
                            const k = Math.pow(shade, 1.4);
                            r += (58 - r) * k * 0.92;
                            g += (238 - g) * k * 0.92;
                            b += (212 - b) * k * 0.92;
                        } else {
                            const k = -shade * 0.3;
                            r *= 1 - k;
                            g *= 1 - k * 0.7;
                            b *= 1 - k * 0.6;
                        }
                        data[p] = r;
                        data[p + 1] = g;
                        data[p + 2] = b;
                        data[p + 3] = 255;
                    }
                }
            }

            offCtx.putImageData(frameData, 0, 0);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, cssW, cssH);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.filter = 'blur(0.6px)';
            ctx.drawImage(off, 0, 0, cols, rows, 0, 0, cssW, cssH);
            ctx.filter = 'none';

            const driftX = Math.sin(Date.now() * 0.00016) * 9;
            const driftY = Math.cos(Date.now() * 0.00013) * 7;
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.globalCompositeOperation = light ? 'soft-light' : 'screen';
            ctx.globalAlpha = light ? 0.5 : 0.3;
            ctx.filter = 'blur(2px)';
            const caustic = light ? causticLight : causticDark;
            ctx.drawImage(caustic, 0, 0, caustic.width, caustic.height, driftX, driftY, cssW, cssH);
            ctx.filter = 'none';
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';

            const shoreHeight = Math.max(22, Math.min(38, cssH * 0.055));
            const wave = (x: number) => cssH - shoreHeight + Math.sin(x / 92) * 3 + Math.sin(x / 41 + 1.3) * 1.4;

            ctx.beginPath();
            ctx.moveTo(0, cssH);
            ctx.lineTo(0, wave(0));
            for (let x = 0; x <= cssW; x += 6) ctx.lineTo(x, wave(x));
            ctx.lineTo(cssW, cssH);
            ctx.closePath();
            if (light) {
                const sand = ctx.createLinearGradient(0, cssH - shoreHeight, 0, cssH);
                sand.addColorStop(0, 'rgba(249,235,205,0.95)');
                sand.addColorStop(1, 'rgba(243,222,183,1)');
                ctx.fillStyle = sand;
                ctx.fill();
                ctx.beginPath();
                ctx.moveTo(0, wave(0));
                for (let x = 0; x <= cssW; x += 6) ctx.lineTo(x, wave(x));
                ctx.strokeStyle = 'rgba(255,255,255,0.9)';
                ctx.lineWidth = 1.6;
                ctx.stroke();
            } else {
                const night = ctx.createLinearGradient(0, cssH - shoreHeight, 0, cssH);
                night.addColorStop(0, 'rgba(6,44,52,0.55)');
                night.addColorStop(1, 'rgba(2,18,26,0.9)');
                ctx.fillStyle = night;
                ctx.fill();
                ctx.beginPath();
                ctx.moveTo(0, wave(0));
                for (let x = 0; x <= cssW; x += 6) ctx.lineTo(x, wave(x));
                ctx.strokeStyle = 'rgba(61,240,210,0.6)';
                ctx.lineWidth = 1.2;
                ctx.shadowColor = 'rgba(61,240,210,0.85)';
                ctx.shadowBlur = 14;
                ctx.stroke();
                ctx.shadowBlur = 0;
            }

            if (!light) {
                for (const point of plankton) {
                    const gx = Math.min(cols - 2, Math.max(1, Math.round(point.x / cell)));
                    const gy = Math.min(rows - 2, Math.max(1, Math.round(point.y / cell)));
                    const energy = Math.min(1, Math.abs(curr[gy * cols + gx]) / 26);
                    const alpha = 0.1 + energy * 0.85;
                    const size = point.r * (3 + energy * 5);
                    ctx.globalAlpha = alpha;
                    ctx.drawImage(glow, point.x - size / 2, point.y - size / 2, size, size);
                }
                ctx.globalAlpha = 1;
            }
        }

        function loop(now: number) {
            raf = window.requestAnimationFrame(loop);
            if (!reduced && now - lastDrop > 3200 && cssW > 0) {
                lastDrop = now;
                dropLocal(Math.random() * cssW, Math.random() * cssH, 7);
            }
            step();
            render();
        }

        let lastPoint: { x: number; y: number } | null = null;

        function onMove(event: PointerEvent) {
            const rect = host!.getBoundingClientRect();
            const x = event.clientX - rect.left;
            const y = event.clientY - rect.top;
            if (lastPoint) {
                const dx = x - lastPoint.x;
                const dy = y - lastPoint.y;
                const distance = Math.sqrt(dx * dx + dy * dy);
                if (distance > 0.4) {
                    const steps = Math.min(10, Math.max(1, Math.round(distance / (cell * 3))));
                    const force = Math.min(120, 26 + distance * 1.4);
                    for (let s = 1; s <= steps; s++) {
                        const t = s / steps;
                        dropLocal(lastPoint.x + dx * t, lastPoint.y + dy * t, force / steps);
                    }
                }
            }
            lastPoint = { x, y };
        }

        function onDown(event: PointerEvent) {
            const rect = host!.getBoundingClientRect();
            dropLocal(event.clientX - rect.left, event.clientY - rect.top, 150);
        }

        function onLeave() {
            lastPoint = null;
        }

        let resizeTimer = 0;
        const observer = new ResizeObserver(() => {
            window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(() => {
                if (!canvas) return;
                const rect = host!.getBoundingClientRect();
                const width = Math.round(rect.width);
                const height = Math.round(rect.height);
                if (lastW > 0 && Math.abs(width - lastW) < 2 && Math.abs(height - lastH) < 90) {
                    cssH = Math.max(1, height);
                    canvas.height = Math.round(cssH * dpr);
                    canvas.style.height = cssH + 'px';
                    lastH = height;
                    render();
                    return;
                }
                setup();
                if (reduced) render();
            }, 120);
        });

        setup();
        render();
        observer.observe(host);

        if (!reduced) {
            raf = window.requestAnimationFrame(loop);
            host.addEventListener('pointermove', onMove, { passive: true });
            host.addEventListener('pointerdown', onDown, { passive: true });
            host.addEventListener('pointerleave', onLeave);
        }

        const onVisibility = () => {
            if (reduced) return;
            if (document.hidden) {
                window.cancelAnimationFrame(raf);
            } else {
                raf = window.requestAnimationFrame(loop);
            }
        };
        document.addEventListener('visibilitychange', onVisibility);

        return () => {
            window.cancelAnimationFrame(raf);
            window.clearTimeout(resizeTimer);
            observer.disconnect();
            document.removeEventListener('visibilitychange', onVisibility);
            host.removeEventListener('pointermove', onMove);
            host.removeEventListener('pointerdown', onDown);
            host.removeEventListener('pointerleave', onLeave);
        };
    }, []);

    return <canvas ref={canvasRef} className="tt-water" aria-hidden="true" />;
}
