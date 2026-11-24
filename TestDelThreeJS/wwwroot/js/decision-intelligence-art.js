// Original, time-sampled diagrams for the framework introduction. No images or
// incremental animation state are needed, so still review and seeking agree.
const COLOR = Object.freeze({
    paper: '#f7f5ef', panel: '#fbfaf6', ink: '#36342f', green: '#3d6252',
    muted: '#6b685e', line: '#d7d3c8', tint: '#edf2eb'
});
const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => { const t = clamp(value); return t * t * (3 - 2 * t); };

function path(ctx, x, y, width, height, radius = 10) {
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

function card(ctx, x, y, width, height, active = false) {
    ctx.save();
    ctx.shadowColor = 'rgba(54,52,47,.045)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    path(ctx, x, y, width, height);
    ctx.fillStyle = active ? COLOR.tint : COLOR.panel;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = active ? COLOR.green : COLOR.line;
    ctx.lineWidth = active ? 2.2 : 1.7;
    ctx.stroke();
    ctx.restore();
}

function text(ctx, value, x, y, size = 24, color = COLOR.ink, align = 'center', serif = false, weight = 500) {
    ctx.font = `${weight} ${size}px ${serif ? SERIF : SANS}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(value, x, y);
}

function wrapped(ctx, value, x, centerY, width, size = 24, lineHeight = 30, serif = false, color = COLOR.ink) {
    ctx.font = `500 ${size}px ${serif ? SERIF : SANS}`;
    const lines = [];
    let line = '';
    for (const word of value.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; }
        else line = next;
    }
    if (line) lines.push(line);
    const first = centerY - (lines.length - 1) * lineHeight / 2 + size * .34;
    lines.forEach((part, index) => text(ctx, part, x, first + index * lineHeight, size, color, 'center', serif));
}

function dot(ctx, x, y, radius = 5, color = COLOR.green) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
}

function connection(ctx, start, end, time, phase = 0, bend = 0) {
    const control = [(start[0] + end[0]) / 2 + bend, (start[1] + end[1]) / 2];
    ctx.beginPath();
    ctx.moveTo(...start);
    ctx.quadraticCurveTo(...control, ...end);
    ctx.strokeStyle = COLOR.line;
    ctx.lineWidth = 2;
    ctx.stroke();
    const t = ((time * .24 + phase) % 1 + 1) % 1;
    const oneMinus = 1 - t;
    dot(ctx,
        oneMinus * oneMinus * start[0] + 2 * oneMinus * t * control[0] + t * t * end[0],
        oneMinus * oneMinus * start[1] + 2 * oneMinus * t * control[1] + t * t * end[1], 4.5);
}

function intro(ctx, time, closing = false) {
    const points = [[380, 55], [630, 165], [535, 335], [225, 335], [130, 165]];
    const labels = ['Frame', 'Gather', 'Execute', 'Communicate', 'Assure'];
    const center = [380, 191];
    points.forEach((point, index) => {
        connection(ctx, center, point, time, index * .16);
        if (closing) connection(ctx, point, points[(index + 1) % points.length], time, index * .2);
    });
    points.forEach((point, index) => {
        const alpha = closing ? 1 : .32 + .68 * smooth((time - index * .22) / .75);
        ctx.save(); ctx.globalAlpha *= alpha;
        card(ctx, point[0] - 97, point[1] - 33, 194, 66, index === 4 || closing);
        wrapped(ctx, labels[index], point[0], point[1], 170, 24, 29);
        ctx.restore();
    });
    ctx.beginPath();
    ctx.arc(...center, 78, 0, Math.PI * 2);
    ctx.fillStyle = COLOR.panel; ctx.fill();
    ctx.strokeStyle = COLOR.green; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, 'Human', center[0], 185, 28, COLOR.ink, 'center', true);
    text(ctx, 'judgment', center[0], 217, 28, COLOR.ink, 'center', true);
    if (closing) text(ctx, 'Feedback improves the next decision', 380, 414, 22, COLOR.muted);
}

function framing(ctx, time) {
    const sources = [['Goals', 'Desired outcome'], ['Options', 'Alternatives'], ['Constraints', 'Boundaries']];
    sources.forEach((_, index) => connection(ctx, [235, 92 + index * 119], [394, 211], time, index * .23, 17));
    sources.forEach(([name, detail], index) => {
        const y = 43 + index * 119;
        card(ctx, 25, y, 210, 97, true);
        text(ctx, name, 130, y + 38, 27, COLOR.ink, 'center', true);
        text(ctx, detail, 130, y + 72, 20, COLOR.muted);
    });
    card(ctx, 394, 119, 330, 184, true);
    text(ctx, 'The decision question', 559, 158, 21, COLOR.green);
    wrapped(ctx, 'What are we trying to decide?', 559, 228, 276, 31, 38, true);
}

function gathering(ctx, time) {
    const sources = [['Evidence', 'Relevant facts'], ['Context', 'Decision setting'], ['Expertise', 'Experienced input']];
    const positions = [20, 275, 530];
    positions.forEach((x, index) => connection(ctx, [x + 105, 154], [380, 246], time, index * .24));
    sources.forEach(([name, detail], index) => {
        card(ctx, positions[index], 45, 210, 109, true);
        text(ctx, name, positions[index] + 105, 89, 28, COLOR.ink, 'center', true);
        text(ctx, detail, positions[index] + 105, 124, 20, COLOR.muted);
    });
    card(ctx, 165, 246, 430, 132, true);
    text(ctx, 'Informed view', 380, 298, 34, COLOR.ink, 'center', true);
    text(ctx, 'Relevant · current · connected', 380, 341, 21, COLOR.muted);
}

function execution(ctx, time) {
    const names = ['Intuition', 'Decision rules', 'Quantitative methods'];
    const positions = [20, 275, 530];
    positions.forEach((x, index) => connection(ctx, [x + 105, 166], [380, 263], time, index * .27));
    names.forEach((name, index) => {
        const activated = time >= 11 + index * .7;
        card(ctx, positions[index], 45, 210, 121, activated);
        wrapped(ctx, name, positions[index] + 105, 104, 176, 26, 32, true);
    });
    card(ctx, 208, 263, 344, 100, true);
    text(ctx, 'Choose & act', 380, 325, 34, COLOR.ink, 'center', true);
}

function communication(ctx, time) {
    connection(ctx, [385, 151], [505, 119], time, 0, 15);
    connection(ctx, [385, 267], [505, 318], time, .45, 15);
    card(ctx, 35, 62, 350, 293, true);
    text(ctx, 'Decision summary', 210, 112, 29, COLOR.ink, 'center', true);
    ['Choice', 'Rationale', 'Expected effects'].forEach((label, index) => {
        const y = 164 + index * 67;
        dot(ctx, 66, y - 7, 4);
        text(ctx, label, 87, y, 24, COLOR.ink, 'left');
        ctx.beginPath(); ctx.moveTo(87, y + 15); ctx.lineTo(324 - index * 23, y + 15);
        ctx.strokeStyle = COLOR.line; ctx.lineWidth = 2; ctx.stroke();
    });
    card(ctx, 505, 62, 220, 114);
    text(ctx, 'People', 615, 107, 29, COLOR.ink, 'center', true);
    text(ctx, 'Clear explanation', 615, 143, 20, COLOR.muted);
    card(ctx, 505, 261, 220, 114);
    text(ctx, 'Teams', 615, 306, 29, COLOR.ink, 'center', true);
    text(ctx, 'Shared next steps', 615, 342, 20, COLOR.muted);
}

function assurance(ctx, time) {
    const layers = [
        ['Before', 'Decision readiness', 'Check assumptions and evidence'],
        ['During', 'Execution integrity', 'Verify the approved action'],
        ['After', 'Outcomes & learning', 'Compare outcomes with expectations']
    ];
    ctx.beginPath(); ctx.moveTo(132, 74); ctx.lineTo(132, 310);
    ctx.strokeStyle = COLOR.line; ctx.lineWidth = 2; ctx.stroke();
    const current = Math.floor(Math.max(0, time - 19) / 1.5);
    layers.forEach(([when, title, subtitle], index) => {
        const y = 24 + index * 116;
        const active = current === index || time >= 23.5;
        ctx.beginPath(); ctx.moveTo(132, y + 50); ctx.lineTo(162, y + 50);
        ctx.strokeStyle = active ? COLOR.green : COLOR.line; ctx.lineWidth = 2; ctx.stroke();
        dot(ctx, 132, y + 50, active ? 7 : 5, active ? COLOR.green : COLOR.line);
        text(ctx, when, 29, y + 59, 24, active ? COLOR.green : COLOR.muted, 'left');
        card(ctx, 162, y, 560, 100, active);
        text(ctx, title, 186, y + 39, 28, COLOR.ink, 'left', true);
        text(ctx, subtitle, 186, y + 75, 20, COLOR.muted, 'left');
    });
    text(ctx, 'Review effort follows the stakes.', 380, 412, 23, COLOR.muted);
}

export function paintFrameworkIllustration(ctx, width, height, time, chapterIndex) {
    if (!ctx || !(width > 0) || !(height > 0)) return;
    const t = Number.isFinite(time) ? Math.max(0, Math.min(30, time)) : 0;
    ctx.save();
    ctx.scale(width / 760, height / 430);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    switch (chapterIndex) {
        case 1: framing(ctx, t); break;
        case 2: gathering(ctx, t); break;
        case 3: execution(ctx, t); break;
        case 4: communication(ctx, t); break;
        case 5: assurance(ctx, t); break;
        case 6: intro(ctx, t, true); break;
        default: intro(ctx, t); break;
    }
    ctx.restore();
}
