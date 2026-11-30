// This file is shared by the public preview on Vite and Vercel.
const canvas = document.getElementById('preview');
const download = document.getElementById('download');
const status = document.getElementById('status');

function paint(design) {
  const ctx = canvas.getContext('2d');
  if (!ctx || !design.joints.length) return;
  const xs = design.joints.map(joint => joint.x);
  const ys = design.joints.map(joint => joint.y);
  const left = Math.min(...xs);
  const bottom = Math.min(...ys);
  const width = Math.max(0.5, Math.max(...xs) - left);
  const height = Math.max(0.5, Math.max(...ys) - bottom);
  const scale = Math.min((canvas.width - 36) / width, (canvas.height - 36) / height);
  const project = (x, y) => [
    (canvas.width - width * scale) / 2 + (x - left) * scale,
    (canvas.height + height * scale) / 2 - (y - bottom) * scale,
  ];
  const joints = new Map(design.joints.map(joint => [joint.id, project(joint.x, joint.y)]));
  const bones = new Map(design.bones.map(bone => [bone.id, bone]));
  function anchor(bone, fraction = 0.5) {
    if (!bone) return;
    const start = joints.get(bone.startJointId);
    const end = joints.get(bone.endJointId);
    if (start && end) return start.map((value, i) => value + (end[i] - value) * fraction);
  }
  function line(a, b, color, thickness) {
    if (!a || !b) return;
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
  }
  ctx.lineCap = 'round';
  for (const muscle of design.muscles) {
    line(anchor(bones.get(muscle.startBoneId), muscle.startAnchor),
      anchor(bones.get(muscle.endBoneId), muscle.endAnchor), '#dc5a6e', 2.5);
  }
  for (const bone of design.bones) {
    line(joints.get(bone.startJointId), joints.get(bone.endJointId),
      bone.rigid ? '#b4c8dc' : '#78a0c8', bone.rigid ? 3.5 : 2.5);
  }
  for (const joint of design.joints) {
    ctx.beginPath();
    ctx.arc(...joints.get(joint.id), joint.isWheel ? 5.5 : joint.isFoot ? 5 : 4, 0, Math.PI * 2);
    ctx.fillStyle = joint.isGlove ? '#d35f55' : joint.isFoot ? '#5ac88c' :
      joint.isHead || joint.isLance || joint.isWheel ? '#e6c85a' : '#d2dceb';
    ctx.fill();
  }
}

if (canvas && download) {
  try {
    const response = await fetch(download.href);
    if (!response.ok) throw new Error('Unavailable preview');
    const model = await response.json();
    paint(model.design);
  } catch {
    status.hidden = false;
    status.textContent = 'The preview could not be loaded. Refresh to try again.';
  }
}
