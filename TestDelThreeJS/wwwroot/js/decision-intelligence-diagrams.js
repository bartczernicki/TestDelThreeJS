// Each chapter is a small, real 3D set. The camera and chapter locations belong
// to the world renderer; all positions in this module are local to a chapter.
const COLORS = Object.freeze({
    panel: '#fbfaf6', ink: '#36342f', muted: '#6b685e', green: '#3d6252',
    line: '#d7d3c8', active: '#edf2eb', side: '#d9d6ca'
});
const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const STARTS = [0, 3, 7, 11, 15, 19, 25];
const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => { const t = clamp(value); return t * t * (3 - 2 * t); };

const VERTEX_SHADER = `
    varying vec2 vUv;
    void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

// UV.x is distance along the tube. Only the small moving heads exceed 1.0;
// this leaves the paper, card faces and typography out of the bloom pass.
const FLOW_SHADER = `
    uniform float uTime;
    uniform float uReveal;
    uniform float uPhase;
    uniform float uEmphasis;
    varying vec2 vUv;
    void main() {
        float drawn = 1.0 - smoothstep(uReveal - 0.012, uReveal + 0.012, vUv.x);
        drawn *= smoothstep(0.0, 0.035, uReveal);
        float crest = fract(vUv.x - uTime * 0.20 - uPhase);
        float pulse = pow(1.0 - abs(crest * 2.0 - 1.0), 22.0);
        float head = exp(-pow((vUv.x - uReveal) / 0.026, 2.0));
        head *= 1.0 - smoothstep(0.96, 1.0, uReveal);
        vec3 base = vec3(0.19, 0.32, 0.25);
        vec3 light = vec3(1.5, 2.1, 1.62) * (head + pulse * 0.64) * uEmphasis;
        gl_FragColor = vec4(base + light, drawn * (0.68 + 0.24 * uEmphasis));
    }
`;

// A rounded-rectangle SDF draws just a thin edge, on a separate plane. It can
// shimmer with the moving camera without sampling or distorting the text.
const EDGE_SHADER = `
    uniform vec2 uSize;
    uniform float uRadius;
    uniform float uTime;
    uniform float uEntrance;
    uniform float uPhase;
    uniform float uActive;
    varying vec2 vUv;
    void main() {
        vec2 p = (vUv - 0.5) * (uSize + vec2(4.0));
        vec2 q = abs(p) - (uSize * 0.5 - vec2(uRadius));
        float distanceToEdge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
        float edge = 1.0 - smoothstep(0.35, 1.35, abs(distanceToEdge));
        float sweep = pow(max(0.0, sin(vUv.x * 4.5 + vUv.y * 2.1 - uTime * 0.85 + uPhase)), 18.0);
        vec3 color = mix(vec3(0.24, 0.38, 0.30), vec3(1.14, 1.36, 1.13), sweep * 0.40);
        float alpha = edge * uEntrance * (0.10 + uActive * 0.17 + sweep * 0.22);
        gl_FragColor = vec4(color, alpha);
    }
`;

function roundedPath(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
}

function text(ctx, value, x, y, size, { color = COLORS.ink, align = 'center', sans = false, weight = 400 } = {}) {
    ctx.font = `${weight} ${size}px ${sans ? SANS : SERIF}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
}

function linesFor(ctx, value, maxWidth, size, sans = false) {
    ctx.font = `${size}px ${sans ? SANS : SERIF}`;
    const lines = [];
    for (const paragraph of value.split('\n')) {
        let line = '';
        for (const word of paragraph.split(/\s+/)) {
            const next = line ? `${line} ${word}` : word;
            if (line && ctx.measureText(next).width > maxWidth) {
                lines.push(line);
                line = word;
            } else line = next;
        }
        if (line) lines.push(line);
    }
    return lines;
}

function labelPainter(title, subtitle, fontSize = 38) {
    return (ctx, width, height, active) => {
        const titleLines = linesFor(ctx, title, width - 28, fontSize);
        const subtitleLines = subtitle ? linesFor(ctx, subtitle, width - 30, 28, true) : [];
        const titleStep = fontSize * 1.04;
        const subtitleStep = 32;
        const block = titleLines.length * titleStep + (subtitleLines.length ? 12 + subtitleLines.length * subtitleStep : 0);
        let y = (height - block) / 2 + titleStep / 2;
        titleLines.forEach(line => {
            text(ctx, line, width / 2, y, fontSize, { color: active ? COLORS.green : COLORS.ink });
            y += titleStep;
        });
        if (subtitleLines.length) y += 12 + (subtitleStep - titleStep) / 2;
        subtitleLines.forEach(line => {
            text(ctx, line, width / 2, y, 28, { color: COLORS.muted, sans: true });
            y += subtitleStep;
        });
    };
}

export function createFrameworkDiagrams(THREE, { register: _register } = {}) {
    const resources = new Set();
    const keep = resource => { resources.add(resource); return resource; };
    const groups = Array.from({ length: 7 }, (_, index) => {
        const group = new THREE.Group();
        group.name = `framework-chapter-${index}`;
        group.userData.chapterIndex = index;
        group.userData.labels = [];
        group.userData.localEnvelope = { x: [-360, 360], y: [-210, 210], z: [-120, 120] };
        return group;
    });
    const cards = [];
    const flows = [];
    const assuranceCards = [];
    let disposed = false;

    function dispose() {
        if (disposed) return;
        disposed = true;
        for (const resource of resources) resource.dispose?.();
        resources.clear();
        for (const group of groups) group.clear();
        cards.length = 0;
        flows.length = 0;
        assuranceCards.length = 0;
    }

    function slabGeometry(width, height, radius, depth) {
        const shape = new THREE.Shape();
        const x = -width / 2, y = -height / 2;
        shape.moveTo(x + radius, y);
        shape.lineTo(x + width - radius, y);
        shape.quadraticCurveTo(x + width, y, x + width, y + radius);
        shape.lineTo(x + width, y + height - radius);
        shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
        shape.lineTo(x + radius, y + height);
        shape.quadraticCurveTo(x, y + height, x, y + height - radius);
        shape.lineTo(x, y + radius);
        shape.quadraticCurveTo(x, y, x + radius, y);
        const geometry = keep(new THREE.ExtrudeGeometry(shape, {
            depth, bevelEnabled: true, bevelThickness: 1.25, bevelSize: 1.25,
            bevelSegments: 3, curveSegments: 12, steps: 1
        }));
        geometry.translate(0, 0, -depth / 2);
        return geometry;
    }

    const faceMaterial = keep(new THREE.MeshStandardMaterial({ color: COLORS.panel, roughness: 0.88, metalness: 0.015 }));
    const sideMaterial = keep(new THREE.MeshStandardMaterial({ color: COLORS.side, roughness: 0.76, metalness: 0.025 }));

    function card(chapter, {
        title, subtitle, width = 210, height = 100, depth = 14, position = [0, 0, 0],
        rotation = [0, 0, 0], delay = 0, fontSize = 38, painter, active = false
    }) {
        const group = new THREE.Group();
        group.name = `card-${title.replaceAll('\n', ' ')}`;
        group.userData.label = title.replaceAll('\n', ' ');
        group.userData.labelFontSize = fontSize;
        group.userData.secondaryFontSize = subtitle || painter ? 28 : null;
        group.userData.faceSize = [width, height];
        groups[chapter].userData.labels.push(group.userData.label);
        const body = new THREE.Mesh(slabGeometry(width, height, 13, depth), [faceMaterial, sideMaterial]);
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);

        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(width * 2);
        canvas.height = Math.ceil(height * 2);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas drawing is unavailable for the framework cards.');
        const texture = keep(new THREE.CanvasTexture(canvas));
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        const face = new THREE.Mesh(
            keep(new THREE.PlaneGeometry(width, height)),
            keep(new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }))
        );
        face.position.z = depth / 2 + 1.6;
        group.add(face);
        const edgeMaterial = keep(new THREE.ShaderMaterial({
            vertexShader: VERTEX_SHADER, fragmentShader: EDGE_SHADER,
            uniforms: {
                uSize: { value: new THREE.Vector2(width, height) }, uRadius: { value: 13 },
                uTime: { value: 0 }, uEntrance: { value: 0 }, uPhase: { value: cards.length * 0.73 },
                uActive: { value: active ? 1 : 0 }
            }, transparent: true, depthWrite: false, toneMapped: false
        }));
        const edge = new THREE.Mesh(keep(new THREE.PlaneGeometry(width + 4, height + 4)), edgeMaterial);
        edge.position.z = depth / 2 + 1.9;
        group.add(edge);
        const paintContent = painter || labelPainter(title, subtitle, fontSize);
        let lastActive;
        const item = {
            group, chapter, width, height, position: [...position], rotation: [...rotation], delay,
            phase: cards.length * 0.67, edgeMaterial,
            setActive(value) {
                if (lastActive === value) return;
                lastActive = value;
                ctx.setTransform(2, 0, 0, 2, 0, 0);
                ctx.clearRect(0, 0, width, height);
                roundedPath(ctx, 0.5, 0.5, width - 1, height - 1, 12);
                ctx.fillStyle = value ? COLORS.active : COLORS.panel;
                ctx.fill();
                ctx.strokeStyle = value ? '#a8b8a8' : COLORS.line;
                ctx.lineWidth = 1;
                ctx.stroke();
                paintContent(ctx, width, height, value);
                texture.needsUpdate = true;
                edgeMaterial.uniforms.uActive.value = value ? 1 : 0;
            }
        };
        item.setActive(active);
        cards.push(item);
        groups[chapter].add(group);
        return item;
    }

    function flow(chapter, points, { delay = 0.22, duration = 0.9, radius = 1.7, emphasis = 1 } = {}) {
        const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)), false, 'centripetal', 0.5);
        const material = keep(new THREE.ShaderMaterial({
            vertexShader: VERTEX_SHADER, fragmentShader: FLOW_SHADER,
            uniforms: {
                uTime: { value: 0 }, uReveal: { value: 0 }, uPhase: { value: flows.length * 0.137 },
                uEmphasis: { value: emphasis }
            }, transparent: true, depthWrite: false, toneMapped: false
        }));
        const mesh = new THREE.Mesh(keep(new THREE.TubeGeometry(curve, 64, radius, 6, false)), material);
        mesh.name = 'flowing-framework-connection';
        groups[chapter].add(mesh);
        const item = { material, chapter, delay, duration };
        flows.push(item);
        return item;
    }

    function cycle(chapter) {
        const positions = [[0, 141, -22], [239, 47, 18], [155, -127, 47], [-155, -127, 17], [-239, 47, -18]];
        const labels = ['Frame', 'Gather', 'Execute', 'Communicate', 'Assure'];
        const widths = [184, 198, 208, 292, 198];
        const rotations = [[0.025, 0.025, 0], [0.015, -0.055, -0.018], [-0.025, -0.035, 0.012], [-0.02, 0.045, -0.015], [0.015, 0.055, 0.018]];
        positions.forEach((position, index) => card(chapter, {
            title: labels[index], width: widths[index], height: 84, position,
            rotation: rotations[index], delay: index * 0.065, fontSize: 42
        }));
        card(chapter, { title: 'Human\njudgment', width: 224, height: 108, depth: 16,
            position: [0, 1, 78], delay: 0.12, fontSize: 42, active: true });
        positions.forEach((point, index) => {
            const next = positions[(index + 1) % positions.length];
            const midX = (point[0] + next[0]) / 2;
            const midY = (point[1] + next[1]) / 2;
            const length = Math.hypot(midX, midY) || 1;
            const z = Math.min(point[2], next[2]) - 13;
            flow(chapter, [
                [point[0], point[1], point[2] - 11],
                [midX + midX / length * 36, midY + midY / length * 36, z],
                [next[0], next[1], next[2] - 11]
            ], { delay: 0.16 + index * 0.15, duration: 0.75, emphasis: chapter === 6 ? 1.1 : 0.8 });
        });
    }

    try {
        cycle(0);

        const framing = [
            { title: 'Goals', position: [-225, 127, -28], width: 212 },
            { title: 'Options', position: [-243, 0, 18], width: 208 },
            { title: 'Constraints', position: [-221, -127, 56], width: 246 }
        ];
        framing.forEach((item, index) => {
            card(1, { ...item, height: 88, rotation: [0, (index - 1) * 0.04, (1 - index) * 0.018], delay: index * 0.11, fontSize: 42 });
            const [x, y, z] = item.position;
            flow(1, [[x + item.width / 2 - 4, y, z], [-27, y * 0.76, z - 10], [0, y * 0.26, 50], [20, 0, 64]],
                { delay: 0.35 + index * 0.12, duration: 0.9 });
        });
        card(1, { title: 'Decision\nquestion', subtitle: 'Clarify the choice', width: 292, height: 160,
            position: [168, 0, 75], rotation: [0.02, -0.035, 0], delay: 0.33, fontSize: 42, active: true });

        const gathering = [
            { title: 'Evidence', position: [-227, 128, -31], width: 218 },
            { title: 'Context', position: [-244, 0, 12], width: 202 },
            { title: 'Expertise', position: [-222, -128, 53], width: 220 }
        ];
        gathering.forEach((item, index) => {
            card(2, { ...item, height: 92, rotation: [0.018, (index - 1) * 0.04, (1 - index) * 0.02], delay: index * 0.11, fontSize: 42 });
            const [x, y, z] = item.position;
            flow(2, [[x + item.width / 2 - 3, y, z], [-26, y * 0.85, z + 4], [0, y * 0.33, 45], [17, 0, 65]],
                { delay: 0.3 + index * 0.16, duration: 0.95, radius: 1.8 });
        });
        card(2, { title: 'Informed\nview', subtitle: 'Ready to decide', width: 294, height: 164,
            position: [166, 0, 76], rotation: [0.018, -0.035, 0], delay: 0.35, fontSize: 42, active: true });

        const methods = [
            { title: 'Intuition', subtitle: 'Experience', width: 216, height: 122, position: [-236, 103, -27], fontSize: 42 },
            { title: 'Decision\nrules', width: 200, height: 122, position: [-15, 123, 27], fontSize: 42 },
            { title: 'Quantitative\nmethods', width: 260, height: 132, position: [222, 102, -4], fontSize: 42 }
        ];
        methods.forEach((item, index) => {
            card(3, { ...item, rotation: [0.035, (1 - index) * 0.05, (index - 1) * 0.035], delay: index * 0.1 });
            const [x, y, z] = item.position;
            flow(3, [[x, y - item.height / 2, z], [x * 0.82, -17, z + 12], [x * 0.25, -54, 55], [0, -74, 70]],
                { delay: 0.4 + index * 0.13, duration: 0.9 });
        });
        card(3, { title: 'Choose & act', width: 286, height: 106, position: [0, -130, 80],
            rotation: [-0.025, 0, 0], delay: 0.4, fontSize: 42, active: true });

        card(4, {
            title: 'Decision summary', width: 354, height: 304, position: [-139, 0, 13],
            rotation: [0.015, 0.04, 0], delay: 0, fontSize: 42, painter: (ctx, width) => {
                text(ctx, 'Decision', 26, 44, 42, { align: 'left' });
                text(ctx, 'summary', 26, 88, 42, { align: 'left' });
                ctx.strokeStyle = COLORS.line;
                ctx.lineWidth = 1;
                ctx.beginPath(); ctx.moveTo(26, 119); ctx.lineTo(width - 26, 119); ctx.stroke();
                ['Choice', 'Rationale', 'Expected effects'].forEach((label, index) => {
                    const y = 153 + index * 57;
                    ctx.fillStyle = COLORS.green;
                    ctx.beginPath(); ctx.arc(34, y, 3, 0, Math.PI * 2); ctx.fill();
                    text(ctx, label, 51, y, 32, { align: 'left' });
                });
            }
        });
        card(4, { title: 'People', subtitle: 'Understand', width: 206, height: 122,
            position: [243, 94, 70], rotation: [0.018, -0.045, -0.018], delay: 0.25, fontSize: 42, active: true });
        card(4, { title: 'Teams', subtitle: 'Coordinate', width: 206, height: 122,
            position: [243, -96, -16], rotation: [-0.025, -0.04, 0.018], delay: 0.4, fontSize: 42 });
        flow(4, [[39, 64, 20], [89, 68, 29], [117, 90, 62], [142, 94, 70]], { delay: 0.45, duration: 0.8 });
        flow(4, [[39, -65, 20], [91, -69, 12], [116, -94, -12], [142, -96, -16]], { delay: 0.62, duration: 0.8 });

        const assurances = [
            { title: 'Before', subject: 'Decision readiness', detail: 'Assumptions & evidence', position: [-32, 126, -32] },
            { title: 'During', subject: 'Execution integrity', detail: 'Verify the action', position: [0, 0, 18] },
            { title: 'After', subject: 'Outcomes & learning', detail: 'Learn from results', position: [32, -126, 68] }
        ];
        assurances.forEach((item, index) => {
            assuranceCards.push(card(5, {
                ...item, width: 608, height: 104, rotation: [0.012, (1 - index) * 0.026, 0], delay: index * 0.11, fontSize: 42,
                painter: (ctx, width, height, active) => {
                    text(ctx, item.title, 25, 53, 42, { align: 'left', color: active ? COLORS.green : COLORS.ink });
                    ctx.strokeStyle = COLORS.line;
                    ctx.lineWidth = 1;
                    ctx.beginPath(); ctx.moveTo(171, 21); ctx.lineTo(171, height - 21); ctx.stroke();
                    text(ctx, item.subject, 185, 36, 42, { align: 'left', color: active ? COLORS.green : COLORS.ink });
                    text(ctx, item.detail, 185, 77, 28, { align: 'left', color: COLORS.muted, sans: true });
                }
            }));
        });
        flow(5, [[-32, 72, -28], [-32, 62, -14], [-10, 58, 6], [0, 51, 18]], { delay: 0.45, duration: 0.85 });
        flow(5, [[0, -54, 18], [7, -62, 34], [28, -66, 54], [32, -73, 68]], { delay: 1.7, duration: 0.85 });

        cycle(6);
    } catch (error) {
        dispose();
        throw error;
    }

    function renderAt(time, _state = {}) {
        if (disposed) return;
        const sampledTime = Number.isFinite(time) ? Math.max(0, Math.min(30, time)) : 0;
        for (const item of cards) {
            // A new set settles after the .6s camera whip has brought it into
            // view. The opening set can begin immediately on its first frame.
            const age = sampledTime - STARTS[item.chapter] - (item.chapter === 0 ? 0 : 0.45);
            const entrance = smooth((age - item.delay) / 0.58);
            const hold = smooth((age - 0.7) / 0.9);
            const drift = Math.sin(sampledTime * 0.62 + item.phase) * 1.5 * hold;
            const lift = (1 - entrance) * (item.phase % 2 > 1 ? -23 : 23);
            const entranceTilt = item.width > 500 ? 0.055 : 0.09;
            item.group.position.set(item.position[0], item.position[1] + lift + drift, item.position[2] - (1 - entrance) * 49);
            item.group.rotation.set(
                item.rotation[0] + (1 - entrance) * 0.07,
                item.rotation[1] + (1 - entrance) * (item.phase % 2 > 1 ? -entranceTilt : entranceTilt),
                item.rotation[2] + Math.sin(sampledTime * 0.38 + item.phase) * 0.005 * hold
            );
            item.edgeMaterial.uniforms.uTime.value = sampledTime;
            item.edgeMaterial.uniforms.uEntrance.value = entrance;
        }
        for (const item of flows) {
            const age = sampledTime - STARTS[item.chapter] - (item.chapter === 0 ? 0 : 0.45);
            item.material.uniforms.uTime.value = sampledTime;
            item.material.uniforms.uReveal.value = smooth((age - item.delay) / item.duration);
        }
        const assuranceAge = sampledTime - STARTS[5];
        const activeIndex = Math.min(2, Math.max(0, Math.floor(assuranceAge / 1.5)));
        assuranceCards.forEach((item, index) => item.setActive(assuranceAge >= 4.5 || index === activeIndex));
    }

    renderAt(0);
    return { groups, renderAt, dispose };
}
