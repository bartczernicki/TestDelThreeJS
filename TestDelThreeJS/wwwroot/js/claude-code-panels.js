// Every UI surface is redrawn from story time. Seeking never depends on a prior frame.
const ACCENT = '#ff8a4c';
const WHITE = '#ffffff';
const UI_FONT = '"SF Pro Display", "SF Pro Text", -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
const MONO_FONT = '"SFMono-Regular", "SF Mono", ui-monospace, Menlo, Consolas, monospace';
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const progress = (time, start, end) => clamp((time - start) / (end - start));
const outCubic = value => 1 - (1 - value) ** 3;

function roundedPath(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

function roundedFill(ctx, x, y, width, height, radius, color) {
    roundedPath(ctx, x, y, width, height, radius);
    ctx.fillStyle = color;
    ctx.fill();
}

function text(ctx, value, x, y, size, color = WHITE, weight = 500, align = 'left', mono = false) {
    ctx.font = `${weight} ${size}px ${mono ? MONO_FONT : UI_FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(value, x, y);
}

function trackedText(ctx, value, x, y, size, tracking, color) {
    ctx.font = `650 ${size}px ${UI_FONT}`;
    ctx.textAlign = 'left';
    const letters = [...value];
    const width = letters.reduce((sum, letter) => sum + ctx.measureText(letter).width, 0) + (letters.length - 1) * tracking;
    let cursor = x - width / 2;
    ctx.fillStyle = color;
    for (const letter of letters) {
        ctx.fillText(letter, cursor, y);
        cursor += ctx.measureText(letter).width + tracking;
    }
}

function circle(ctx, x, y, radius, color) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
}

function checkmark(ctx, x, y, size, amount, color = '#76edb5', lineWidth = 6) {
    const points = [[x, y + size * .48], [x + size * .32, y + size * .8], [x + size, y]];
    const lengths = [Math.hypot(size * .32, size * .32), Math.hypot(size * .68, size * .8)];
    let remaining = (lengths[0] + lengths[1]) * clamp(amount);
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (let i = 0; i < 2; i++) {
        const portion = Math.min(1, remaining / lengths[i]);
        ctx.lineTo(points[i][0] + (points[i + 1][0] - points[i][0]) * portion,
            points[i][1] + (points[i + 1][1] - points[i][1]) * portion);
        remaining -= lengths[i];
        if (remaining <= 0) break;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
}

export function createStoryPanels(THREE) {
    const resources = new Set();
    const keep = resource => { resources.add(resource); return resource; };
    const uiLayers = [];
    const groups = Array.from({ length: 4 }, () => new THREE.Group());
    groups.forEach((group, index) => { group.name = `claude-step-${index + 1}`; });
    let disposed = false;

    function canvasLayer(width, height, pixelWidth, pixelHeight, painter, options = {}) {
        const canvas = document.createElement('canvas');
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('A canvas drawing context is required for the story UI.');
        const texture = keep(new THREE.CanvasTexture(canvas));
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        const material = keep(new THREE.MeshBasicMaterial({
            map: texture, transparent: true, depthWrite: false,
            depthTest: options.depthTest ?? true, toneMapped: false
        }));
        const plane = new THREE.Mesh(keep(new THREE.PlaneGeometry(width, height)), material);
        if (options.renderOrder !== undefined) plane.renderOrder = options.renderOrder;
        uiLayers.push({ canvas, ctx, texture, painter });
        return plane;
    }

    function roundedGeometry(width, height, radius, depth = .16) {
        const shape = new THREE.Shape();
        const left = -width / 2, bottom = -height / 2;
        const r = Math.min(radius, width / 2, height / 2);
        shape.moveTo(left + r, bottom);
        shape.lineTo(left + width - r, bottom);
        shape.quadraticCurveTo(left + width, bottom, left + width, bottom + r);
        shape.lineTo(left + width, bottom + height - r);
        shape.quadraticCurveTo(left + width, bottom + height, left + width - r, bottom + height);
        shape.lineTo(left + r, bottom + height);
        shape.quadraticCurveTo(left, bottom + height, left, bottom + height - r);
        shape.lineTo(left, bottom + r);
        shape.quadraticCurveTo(left, bottom, left + r, bottom);
        const geometry = keep(new THREE.ExtrudeGeometry(shape, {
            depth, bevelEnabled: true, bevelThickness: .055, bevelSize: .055,
            bevelSegments: 3, curveSegments: 10, steps: 1
        }));
        geometry.translate(0, 0, -depth / 2);
        return geometry;
    }

    function glassPanel(width, height, painter, options = {}) {
        const panel = new THREE.Group();
        const depth = options.depth ?? .16;
        const glass = keep(new THREE.MeshPhysicalMaterial({
            color: options.tint ?? 0xc4cbef, transmission: options.transmission ?? .92,
            roughness: .4, thickness: depth * 1.6, ior: 1.45,
            clearcoat: .6, clearcoatRoughness: .22, metalness: 0,
            attenuationColor: new THREE.Color(0xc8c1f2), attenuationDistance: 7,
            envMapIntensity: 1.1
        }));
        const slab = new THREE.Mesh(roundedGeometry(width, height, options.radius ?? .24, depth), glass);
        panel.add(slab);
        const pixelWidth = options.pixelWidth ?? Math.round(width * 128);
        const pixelHeight = options.pixelHeight ?? Math.round(height * 128);
        const face = canvasLayer(width, height, pixelWidth, pixelHeight, (ctx, w, h, time) => {
            if (options.faceFill !== false) {
                roundedFill(ctx, 3, 3, w - 6, h - 6, 28, options.faceFill ?? 'rgba(14, 18, 35, .18)');
            }
            roundedPath(ctx, 3, 3, w - 6, h - 6, 28);
            ctx.strokeStyle = 'rgba(255,255,255,.62)';
            ctx.lineWidth = 2;
            ctx.stroke();
            painter(ctx, w, h, time);
        }, options);
        face.position.z = depth / 2 + .065;
        panel.add(face);
        panel.userData.glass = glass;
        panel.userData.face = face;
        return panel;
    }

    function heading(index, word) {
        const width = index === 3 ? 5.6 : 13;
        const plane = canvasLayer(width, 2, Math.round(width * 120), 240, (ctx, w) => {
            trackedText(ctx, `STEP 0${index + 1}`, w / 2, 57, 32, 5, ACCENT);
            text(ctx, word, w / 2, 185, 114, WHITE, 650, 'center');
        });
        plane.position.set(index === 3 ? -3.6 : 0, index === 3 ? 3.2 : 5.2, .25);
        groups[index].add(plane);
    }
    try {
        ['Describe', 'Plan', 'Build', 'Ship'].forEach((word, index) => heading(index, word));
    
        // STEP 01 — describe the idea.
        const message = 'Build me a habit tracker with streaks.';
        const chat = glassPanel(12, 2.35, (ctx, w, h, time) => {
            text(ctx, 'YOU', 54, 64, 25, 'rgba(255,255,255,.7)', 650);
            const count = Math.floor(message.length * progress(time, .25, 1.5));
            const typed = message.slice(0, count);
            text(ctx, typed, 54, 182, 43, WHITE, 500);
            if (Math.floor(time * 2.7) % 2 === 0 || time < .25) {
                ctx.fillStyle = ACCENT;
                ctx.fillRect(58 + ctx.measureText(typed).width, 139, 3, 52);
            }
            const lit = outCubic(progress(time, 1.45, 1.72));
            ctx.save();
            ctx.shadowColor = ACCENT;
            ctx.shadowBlur = lit * 27;
            roundedFill(ctx, w - 148, 104, 92, 92, 27, lit > .05 ? ACCENT : 'rgba(255,255,255,.12)');
            ctx.restore();
            ctx.beginPath();
            ctx.moveTo(w - 102, 169);
            ctx.lineTo(w - 102, 130);
            ctx.moveTo(w - 119, 147);
            ctx.lineTo(w - 102, 130);
            ctx.lineTo(w - 85, 147);
            ctx.strokeStyle = WHITE;
            ctx.lineWidth = 5;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();
        }, { pixelWidth: 1536, pixelHeight: 300 });
        chat.position.set(0, 1.25, .15);
        groups[0].add(chat);
        const replyText = "On it. Here's the plan.";
        const reply = glassPanel(10.5, 2.2, (ctx, w, h, time) => {
            circle(ctx, 65, 58, 12, ACCENT);
            text(ctx, 'CLAUDE CODE', 96, 68, 27, 'rgba(255,255,255,.76)', 650);
            if (time < 2.1) {
                for (let i = 0; i < 3; i++) {
                    circle(ctx, 69 + i * 38, 159, 9,
                        `rgba(255,255,255,${.4 + .5 * (.5 + .5 * Math.sin(time * 10 - i * 1.2))})`);
                }
            } else {
                const typed = replyText.slice(0, Math.ceil(replyText.length * progress(time, 2.1, 2.5)));
                text(ctx, typed, 55, 174, 49, WHITE, 500);
            }
        }, { pixelWidth: 1344, pixelHeight: 282 });
        reply.position.set(-.7, -1.6, .4);
        groups[0].add(reply);
    
        // STEP 02 — a genuine stack in depth, rather than a flat checklist.
        const tasks = ['Create the app shell', 'Add daily habits', 'Track completions', 'Calculate streaks', 'Add the weekly chart'];
        const taskCards = tasks.map((task, index) => {
            const card = glassPanel(11.4, 1.12, (ctx, w, h, time) => {
                const checked = outCubic(progress(time, 3.7 + index * .39, 3.94 + index * .39));
                roundedPath(ctx, 43, 43, 55, 55, 15);
                ctx.fillStyle = checked > .05 ? `rgba(118,237,181,${.08 + checked * .08})` : 'rgba(255,255,255,.04)';
                ctx.fill();
                ctx.strokeStyle = checked > .05 ? '#76edb5' : 'rgba(255,255,255,.55)';
                ctx.lineWidth = 3;
                ctx.stroke();
                if (checked > 0) checkmark(ctx, 54, 56, 33, checked, '#76edb5', 5);
                text(ctx, task, 132, 89, 43, checked > .8 ? 'rgba(255,255,255,.65)' : WHITE, 500);
                const strike = outCubic(progress(time, 3.82 + index * .39, 4.1 + index * .39));
                const textWidth = ctx.measureText(task).width;
                ctx.beginPath();
                ctx.moveTo(132, 75);
                ctx.lineTo(132 + textWidth * strike, 75);
                ctx.strokeStyle = 'rgba(255,255,255,.72)';
                ctx.lineWidth = 2;
                ctx.stroke();
                text(ctx, checked > .9 ? 'DONE' : 'TO DO', w - 52, 84, 25,
                    checked > .9 ? '#76edb5' : 'rgba(255,255,255,.45)', 650, 'right');
            }, { pixelWidth: 1458, pixelHeight: 143, radius: .21 });
            card.rotation.y = -.035 + index * .012;
            groups[1].add(card);
            return card;
        });
    
        // STEP 03 — syntax-coloured React, with orbiting glass file tiles.
        const tokenColors = {
            keyword: '#c5a7ff', name: '#8fcaff', string: '#a7edc5', number: '#ffbd86',
            tag: '#ff9a77', text: '#edf4ff', punctuation: '#acbdd4'
        };
        const codeLines = [
            [['keyword', 'export default function '], ['name', 'HabitTracker'], ['punctuation', '() {']],
            [['text', '  '], ['keyword', 'const '], ['text', 'habits = '], ['punctuation', '['], ['string', '"Read", "Move", "Hydrate"'], ['punctuation', '];']],
            [],
            [['text', '  '], ['keyword', 'return '], ['punctuation', '(']],
            [['text', '    '], ['tag', '<Dashboard '], ['name', 'streak'], ['punctuation', '={'], ['number', '12'], ['punctuation', '}'], ['tag', '>']],
            [['text', '      '], ['punctuation', '{'], ['text', 'habits.map(habit => '], ['tag', '<Habit '], ['name', 'name'], ['punctuation', '={'], ['text', 'habit'], ['punctuation', '} '], ['tag', '/>'], ['punctuation', ')}']],
            [['text', '    '], ['tag', '</Dashboard>']],
            [['text', '  '], ['punctuation', ');']],
            [['punctuation', '}']]
        ];
        const codeLength = codeLines.reduce((sum, line) => sum + line.reduce((count, token) => count + token[1].length, 0) + 1, 0);
        const editor = glassPanel(10.3, 6.05, (ctx, w, h, time) => {
            const background = ctx.createLinearGradient(0, 0, w, h);
            background.addColorStop(0, 'rgba(12,17,31,.94)');
            background.addColorStop(1, 'rgba(21,22,43,.9)');
            roundedFill(ctx, 5, 5, w - 10, h - 10, 28, background);
            ['#ff716e', '#ffcd66', '#7ee2a8'].forEach((color, index) => circle(ctx, 62 + index * 43, 57, 12, color));
            text(ctx, 'habit-tracker', w / 2, 71, 29, '#aabbd2', 500, 'center');
            roundedFill(ctx, 30, 103, 337, 74, 12, 'rgba(255,255,255,.065)');
            text(ctx, 'App.jsx', 71, 153, 34, WHITE, 500);
            text(ctx, 'HabitList.jsx', 419, 153, 34, '#8598b3', 400);
            ctx.fillStyle = ACCENT;
            ctx.fillRect(40, 174, 315, 3);
            ctx.fillStyle = 'rgba(255,255,255,.08)';
            ctx.fillRect(26, 190, w - 52, 2);
            let remaining = Math.floor(codeLength * progress(time, 6.2, 8.65));
            let cursor = null;
            codeLines.forEach((line, lineIndex) => {
                const y = 281 + lineIndex * 77;
                text(ctx, String(lineIndex + 1), 83, y, 33, '#586b86', 400, 'right', true);
                let x = 135;
                let atEnd = false;
                for (const [type, value] of line) {
                    const visible = value.slice(0, Math.max(0, remaining));
                    if (visible) text(ctx, visible, x, y, 41, tokenColors[type], 400, 'left', true);
                    ctx.font = `400 41px ${MONO_FONT}`;
                    x += ctx.measureText(visible).width;
                    if (remaining < value.length && !cursor) { cursor = { x, y }; atEnd = true; }
                    remaining -= value.length;
                }
                if (remaining === 0 && !cursor) cursor = { x, y };
                remaining -= 1;
                if (atEnd) remaining = Math.min(remaining, -1);
            });
            if (time >= 6.2 && time < 8.75 && cursor && Math.floor(time * 3) % 2 === 0) {
                ctx.fillStyle = 'rgba(255,255,255,.9)';
                ctx.fillRect(cursor.x + 3, cursor.y - 42, 3, 49);
            }
            ctx.fillStyle = 'rgba(255,255,255,.07)';
            ctx.fillRect(26, h - 70, w - 52, 2);
            text(ctx, 'React · JSX', 49, h - 24, 27, '#899db9', 500);
            text(ctx, 'Claude Code', w - 49, h - 24, 27, '#a9bbd3', 500, 'right');
        }, { pixelWidth: 2048, pixelHeight: 1204, faceFill: false, tint: 0x7a83af });
        editor.position.set(0, -.05, .5);
        groups[2].add(editor);
        const fileNames = ['App.jsx', 'HabitList.jsx', 'StreakCard.jsx', 'WeeklyChart.jsx', 'styles.css', 'App.test.jsx'];
        const files = fileNames.map((fileName, index) => {
            const tile = glassPanel(2.6, .72, (ctx, w, h) => {
                text(ctx, index === 4 ? '{ }' : '</>', 25, h * .61, 40, ACCENT, 600, 'left', true);
                text(ctx, fileName, 115, h * .61, 42, WHITE, 500);
            }, { pixelWidth: 624, pixelHeight: 173, radius: .15, tint: 0xbec7f1 });
            groups[2].add(tile);
            return tile;
        });
        const tests = glassPanel(4.8, .78, (ctx, w, h) => {
            roundedFill(ctx, 4, 4, w - 8, h - 8, 22, 'rgba(16,74,52,.65)');
            text(ctx, '✓ 12 tests passed', w / 2, h * .66, 46, '#8af1bd', 650, 'center');
        }, { pixelWidth: 960, pixelHeight: 156, radius: .18, tint: 0x94e4bc });
        tests.position.set(2.4, -2.5, 1.05);
        groups[2].add(tests);
    
        // STEP 04 — a complete habit app on a physical glass phone.
        function drawPhone(ctx, w, h, time) {
            const top = ctx.createLinearGradient(0, 0, w, h);
            top.addColorStop(0, 'rgba(21,24,43,.98)');
            top.addColorStop(.55, 'rgba(14,19,32,.98)');
            top.addColorStop(1, 'rgba(24,24,42,.98)');
            roundedFill(ctx, 9, 9, w - 18, h - 18, 75, top);
            text(ctx, '9:41', 72, 78, 31, WHITE, 650);
            roundedFill(ctx, w / 2 - 124, 39, 248, 58, 29, '#080b13');
            ctx.strokeStyle = 'rgba(255,255,255,.8)';
            ctx.lineWidth = 4;
            roundedPath(ctx, w - 132, 48, 55, 26, 7); ctx.stroke();
            roundedFill(ctx, w - 125, 55, 39, 12, 3, '#ffffff');
            roundedFill(ctx, w - 73, 56, 6, 10, 2, 'rgba(255,255,255,.7)');
            trackedText(ctx, 'YOUR EVERYDAY', w / 2, 171, 28, 5, ACCENT);
            text(ctx, 'Make it a habit.', 71, 265, 68, WHITE, 650);
            text(ctx, 'Small steps. A little better, every day.', 73, 313, 35, '#a6b6cd', 400);
            const streak = Math.round(12 * outCubic(progress(time, 10.35, 11.3)));
            const streakFill = ctx.createLinearGradient(63, 355, w - 63, 650);
            streakFill.addColorStop(0, 'rgba(255,138,76,.22)');
            streakFill.addColorStop(1, 'rgba(255,138,76,.06)');
            roundedFill(ctx, 63, 355, w - 126, 314, 38, streakFill);
            roundedPath(ctx, 63, 355, w - 126, 314, 38);
            ctx.strokeStyle = 'rgba(255,164,105,.4)'; ctx.lineWidth = 2; ctx.stroke();
            text(ctx, String(streak), 114, 562, 170, '#ffab78', 650);
            text(ctx, 'DAY STREAK', 119, 620, 35, '#ffd1b5', 600);
            ctx.save();
            ctx.translate(w - 230, 492);
            ctx.beginPath();
            ctx.moveTo(0, -79); ctx.bezierCurveTo(39, -31, 61, -4, 55, 38);
            ctx.bezierCurveTo(47, 95, -43, 99, -60, 47);
            ctx.bezierCurveTo(-74, 10, -42, -19, -26, -52);
            ctx.bezierCurveTo(-20, -17, -5, -12, 0, -79);
            ctx.closePath(); ctx.fillStyle = ACCENT; ctx.fill();
            ctx.beginPath(); ctx.moveTo(1, 5); ctx.bezierCurveTo(30, 39, 24, 71, 0, 75);
            ctx.bezierCurveTo(-25, 73, -31, 45, 1, 5); ctx.fillStyle = '#ffddab'; ctx.fill();
            ctx.restore();
            text(ctx, 'Today', 75, 751, 43, WHITE, 650);
            const done = [0, 1, 2].filter(index => time >= 10.6 + index * .38).length;
            text(ctx, `${done} of 3 complete`, w - 75, 748, 35, '#adbed5', 400, 'right');
            const habits = [['Read', '20 minutes'], ['Move', '30 minutes'], ['Hydrate', 'Drink more water']];
            habits.forEach(([label, hint], index) => {
                const y = 793 + index * 185;
                const checked = outCubic(progress(time, 10.6 + index * .38, 10.82 + index * .38));
                roundedFill(ctx, 63, y, w - 126, 158, 29, 'rgba(255,255,255,.045)');
                circle(ctx, 132, y + 77, 31, index === 0 ? 'rgba(189,165,255,.16)' : index === 1 ? 'rgba(255,162,108,.16)' : 'rgba(130,193,255,.16)');
                text(ctx, ['R', 'M', 'H'][index], 132, y + 89, 34, ['#cab5ff', '#ffb688', '#9fd2ff'][index], 600, 'center');
                text(ctx, label, 196, y + 68, 41, WHITE, 600);
                text(ctx, hint, 198, y + 111, 35, '#9bacC5', 400);
                const x = w - 153;
                circle(ctx, x, y + 78, 29, checked > .05 ? '#ff8a4c' : 'rgba(255,255,255,.08)');
                if (checked > 0) checkmark(ctx, x - 16, y + 64, 32, checked, '#ffffff', 5);
            });
            text(ctx, 'Your week', 75, 1451, 41, WHITE, 650);
            text(ctx, 'KEEP SHOWING UP', w - 75, 1448, 23, '#9bafca', 600, 'right');
            const chart = outCubic(progress(time, 10.8, 11.7));
            [.32, .51, .42, .65, .8, .71, 1].forEach((value, index) => {
                const x = 94 + index * 126;
                const height = 221 * value * chart;
                roundedFill(ctx, x, 1776 - height, 78, Math.max(4, height), 17,
                    index === 6 ? '#ff8a4c' : 'rgba(255,255,255,.24)');
                text(ctx, ['M', 'T', 'W', 'T', 'F', 'S', 'S'][index], x + 39, 1828, 27,
                    index === 6 ? '#ffb88c' : '#9db0ca', 500, 'center');
            });
            roundedFill(ctx, w / 2 - 140, h - 55, 280, 10, 5, 'rgba(255,255,255,.65)');
        }
        const phone = glassPanel(3.85, 7.5, drawPhone, {
            pixelWidth: 1024, pixelHeight: 1995, depth: .3, radius: .45,
            tint: 0xa1abc9, transmission: .85, faceFill: false
        });
        phone.scale.setScalar(1.24);
        phone.position.set(2.6, 1.1, .45);
        groups[3].add(phone);
        const phoneButtonMaterial = keep(new THREE.MeshPhysicalMaterial({
            color: 0xb9c6dc, metalness: .5, roughness: .25, clearcoat: .8
        }));
        for (const [x, y, height] of [[-1.99, 1.65, .55], [-1.99, .75, .55], [1.99, 1.05, .95]]) {
            const button = new THREE.Mesh(keep(new THREE.BoxGeometry(.06, height, .11)), phoneButtonMaterial);
            button.position.set(x, y, 0);
            phone.add(button);
        }
    
        // Final typography is attached to the camera, so it never drifts out of frame.
        const reveal = new THREE.Group();
        reveal.name = 'claude-code-reveal';
        const scrimMaterial = keep(new THREE.MeshBasicMaterial({
            color: 0x040710, transparent: true, opacity: 0, depthTest: false,
            depthWrite: false, toneMapped: false
        }));
        const scrim = new THREE.Mesh(keep(new THREE.PlaneGeometry(8, 5)), scrimMaterial);
        scrim.position.z = -5;
        scrim.renderOrder = 1000;
        reveal.add(scrim);
        const closingText = canvasLayer(6, 3.3, 1800, 990, (ctx, w, h, time) => {
            const alpha = outCubic(progress(time, 13.4, 14.05));
            ctx.globalAlpha = alpha;
            const offset = (1 - alpha) * 45;
            trackedText(ctx, 'ONE CONVERSATION', w / 2, 330 + offset, 52, 10, '#ffac7c');
            text(ctx, 'Idea → App', w / 2, 555 + offset, 190, WHITE, 650, 'center');
            ctx.globalAlpha = 1;
        }, { depthTest: false, renderOrder: 1002 });
        closingText.position.z = -4.98;
        reveal.add(closingText);
        const pill = glassPanel(3.12, .44, (ctx, w, h, time) => {
            roundedFill(ctx, 3, 3, w - 6, h - 6, h / 2, 'rgba(255,255,255,.075)');
            text(ctx, 'Built with Claude Code', w / 2, h * .655, 43, WHITE, 500, 'center');
        }, {
            pixelWidth: 936, pixelHeight: 132, depth: .04, radius: .21,
            depthTest: false, renderOrder: 1004, tint: 0x9faacd, faceFill: false
        });
        pill.position.set(0, -.98, -4.94);
        pill.children[0].renderOrder = 1003;
        pill.children[0].material.depthTest = false;
        pill.children[0].material.transparent = true;
        reveal.add(pill);
    
        function renderAt(timeSeconds) {
            if (disposed) return;
            const time = clamp(Number.isFinite(timeSeconds) ? timeSeconds : 0, 0, 15);
            reply.visible = time >= 1.65;
            const replyProgress = outCubic(progress(time, 1.65, 1.95));
            reply.scale.setScalar(.92 + replyProgress * .08);
            reply.position.y = -1.6 - (1 - replyProgress) * .25;
            taskCards.forEach((card, index) => {
                const enter = outCubic(progress(time, 3.08 + index * .1, 3.32 + index * .1));
                card.visible = time >= 3.08 + index * .1;
                card.position.set((1 - enter) * .65, 2.55 - index * 1.3, -.72 + index * .36);
                card.scale.setScalar(.96 + enter * .04);
            });
            files.forEach((file, index) => {
                const angle = index * Math.PI / 3 + time * .36;
                const cosine = Math.cos(angle), sine = Math.sin(angle);
                // A perimeter orbit leaves the editor's code clear while preserving depth.
                const x = Math.sign(cosine) * Math.abs(cosine) ** .4 * 6.65;
                const y = Math.sign(sine) * Math.abs(sine) ** .4 * 3.65;
                file.position.set(x, y, -.85 + Math.sin(angle + .4) * .65);
                file.rotation.set(Math.sin(angle) * .055, Math.cos(angle) * .1, Math.sin(angle) * .035);
            });
            tests.visible = time >= 8.75;
            const testEnter = outCubic(progress(time, 8.75, 9.1));
            tests.scale.setScalar(.88 + .12 * testEnter);
            const phoneEnter = outCubic(progress(time, 10, 10.45));
            phone.rotation.set(.035 * (1 - phoneEnter), -.65 + phoneEnter * .56, .12 - phoneEnter * .145);
            phone.position.y = 1.1 + (1 - phoneEnter) * .14;
            reveal.visible = time >= 12.5;
            scrimMaterial.opacity = .77 * outCubic(progress(time, 13.15, 13.6));
            const pillEnter = outCubic(progress(time, 14, 14.4));
            pill.visible = time >= 14;
            pill.scale.setScalar(.94 + pillEnter * .06);
            pill.position.y = -.98 - (1 - pillEnter) * .1;
            for (const layer of uiLayers) {
                const { ctx, canvas, painter, texture } = layer;
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.save();
                painter(ctx, canvas.width, canvas.height, time);
                ctx.restore();
                texture.needsUpdate = true;
            }
        }
    
        function dispose() {
            if (disposed) return;
            disposed = true;
            resources.forEach(resource => resource.dispose());
            uiLayers.length = 0;
            groups.forEach(group => group.clear());
            reveal.clear();
        }
    
        renderAt(0);
        return { groups, reveal, renderAt, dispose };
    } catch (error) {
        resources.forEach(resource => resource.dispose());
        uiLayers.length = 0;
        groups.forEach(group => group.clear());
        throw error;
    }
}
