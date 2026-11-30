import React, { useRef, useState } from 'react';
import { Box } from '@mui/material';
import { keyframes } from '@mui/system';
import { BadgeDesign } from '../../services/clubBadgeService';
import { BadgeArt } from './BadgeArt';

const float = keyframes`0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}`;
const spin = keyframes`0%{transform:rotateY(0) scale(1)}40%{transform:rotateY(200deg) scale(1.15)}100%{transform:rotateY(360deg) scale(1)}`;
const twinkle = keyframes`0%{transform:translate(0,0) scale(0);opacity:0}30%{opacity:1;transform:translate(var(--tx),var(--ty)) scale(1)}100%{transform:translate(calc(var(--tx)*1.6),calc(var(--ty)*1.6)) scale(0);opacity:0}`;

const SPARKS = [
    { tx: '-38px', ty: '-34px', d: 0 }, { tx: '40px', ty: '-28px', d: 0.15 }, { tx: '-44px', ty: '18px', d: 0.3 },
    { tx: '42px', ty: '26px', d: 0.08 }, { tx: '0px', ty: '-48px', d: 0.22 }, { tx: '6px', ty: '46px', d: 0.36 },
];

/**
 * A badge that reacts: it floats gently, tilts in 3D toward the pointer (light and shadow move with it),
 * throws sparkles on hover and does a full spin when clicked or tapped. Motion is skipped for people who
 * ask their device for reduced motion.
 */
export const InteractiveBadge: React.FC<{
    design: BadgeDesign; size?: number; title?: string; locked?: boolean; idle?: boolean; spinOnClick?: boolean; tilt?: number;
}> = ({ design, size = 84, title, locked = false, idle = true, spinOnClick = true, tilt = 22 }) => {
    const ref = useRef<HTMLDivElement>(null);
    const [rot, setRot] = useState({ x: 0, y: 0 });
    const [hover, setHover] = useState(false);
    const [spinKey, setSpinKey] = useState(0);

    const move = (e: React.PointerEvent) => {
        const r = ref.current?.getBoundingClientRect();
        if (!r) return;
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        setRot({ x: -py * tilt, y: px * tilt });
    };
    const reset = () => { setRot({ x: 0, y: 0 }); setHover(false); };
    const doSpin = (e: React.MouseEvent) => { if (spinOnClick && !locked) { e.stopPropagation(); setSpinKey((k) => k + 1); } };

    const lit = 1 + (rot.x * -0.6 + rot.y * 0.4) / 100;
    const shadow = `drop-shadow(${-rot.y * 0.35}px ${6 + rot.x * 0.35}px ${hover ? 10 : 5}px rgba(0,0,0,${hover ? 0.32 : 0.2}))`;

    return (
        <Box
            ref={ref}
            onPointerEnter={() => setHover(true)}
            onPointerMove={move}
            onPointerLeave={reset}
            onClick={doSpin}
            title={spinOnClick && !locked ? `${title || 'Badge'} (click to spin)` : title}
            sx={{
                position: 'relative', width: size, height: size, perspective: '600px', cursor: spinOnClick && !locked ? 'pointer' : 'inherit', touchAction: 'manipulation',
                animation: idle && !hover ? `${float} 3.2s ease-in-out infinite` : undefined,
                '@media (prefers-reduced-motion: reduce)': { animation: 'none', '& *': { animation: 'none !important', transition: 'none !important' } },
            }}
        >
            <Box sx={{
                width: '100%', height: '100%', transformStyle: 'preserve-3d',
                transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg) scale(${hover ? 1.08 : 1})`,
                transition: hover ? 'transform .08s linear' : 'transform .5s cubic-bezier(.2,.9,.3,1.3)',
                filter: locked ? 'grayscale(1)' : `${shadow} brightness(${lit.toFixed(3)}) saturate(${hover ? 1.15 : 1})`,
                opacity: locked ? 0.55 : 1,
            }}>
                <Box key={spinKey} sx={{ width: '100%', height: '100%', animation: spinKey ? `${spin} .9s cubic-bezier(.3,.7,.3,1)` : undefined }}>
                    <BadgeArt design={design} size={size} title={title} />
                </Box>
            </Box>
            {hover && !locked && SPARKS.map((s, i) => (
                <Box key={`${i}-${spinKey}`} aria-hidden sx={{
                    position: 'absolute', left: '50%', top: '50%', ml: '-6px', mt: '-6px', width: 12, height: 12, pointerEvents: 'none',
                    color: i % 2 ? '#f59e0b' : '#a855f7', fontSize: 12, lineHeight: '12px', textAlign: 'center',
                    ['--tx' as any]: `calc(${s.tx} * ${size / 84})`, ['--ty' as any]: `calc(${s.ty} * ${size / 84})`,
                    animation: `${twinkle} 1.4s ease-out ${s.d}s infinite`,
                }}>✦</Box>
            ))}
        </Box>
    );
};
