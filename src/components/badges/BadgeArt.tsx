import React from 'react';
import { BadgeDesign } from '../../services/clubBadgeService';

const PATHS: Record<string, string> = {
    circle: 'M50 4 a46 46 0 1 0 0.01 0 Z',
    shield: 'M50 4 L90 16 V48 C90 74 72 90 50 96 C28 90 10 74 10 48 V16 Z',
    hexagon: 'M50 3 L91 26 V74 L50 97 L9 74 V26 Z',
    star: 'M50 3 L61 30 L91 31 L67 50 L76 80 L50 63 L24 80 L33 50 L9 31 L39 30 Z',
};

/**
 * Draws a club badge: either the uploaded image, or a designed badge (shape, two colours, emoji, short label).
 * Pure SVG, so it looks sharp at any size and needs no download.
 */
export const BadgeArt: React.FC<{ design: BadgeDesign; size?: number; title?: string }> = ({ design, size = 96, title }) => {
    if (design.mode === 'image' && design.imageUrl) {
        return (
            <img src={design.imageUrl} alt={title || 'Badge'} width={size} height={size}
                style={{ width: size, height: size, objectFit: 'contain', display: 'block' }} />
        );
    }
    const id = `g${Math.abs([...(design.color + design.color2 + design.shape)].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % 1e8}`;
    const path = PATHS[design.shape] || PATHS.circle;
    const label = (design.label || '').toUpperCase();
    const isStar = design.shape === 'star';
    return (
        <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={title || 'Badge'} style={{ display: 'block', overflow: 'visible' }}>
            <defs>
                <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor={design.color2} />
                    <stop offset="1" stopColor={design.color} />
                </linearGradient>
            </defs>
            <path d={path} fill={`url(#${id})`} stroke="#141414" strokeWidth="3" strokeLinejoin="round" />
            {!isStar && <path d={path} fill="none" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="2" transform="translate(50 50) scale(0.84) translate(-50 -50)" />}
            <text x="50" y={label ? (isStar ? 56 : 52) : (isStar ? 60 : 58)} textAnchor="middle" dominantBaseline="middle" fontSize={isStar ? 26 : 34}>{design.icon || '🏅'}</text>
            {label && (
                <g>
                    <rect x="14" y="70" width="72" height="16" rx="4" fill="#141414" />
                    <text x="50" y="79" textAnchor="middle" dominantBaseline="middle" fontSize={label.length > 12 ? 7 : 9} fontWeight="800" fill="#ffffff" fontFamily="system-ui, sans-serif" letterSpacing="0.5">{label}</text>
                </g>
            )}
        </svg>
    );
};
