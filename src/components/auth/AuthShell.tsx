import React from 'react';
import { Box, Typography } from '@mui/material';

/** Floating "sticker" chip used in the hero panel. */
const Sticker: React.FC<{ label: string; bg: string; rotate: number; top: string; left: string; delay: number }> = ({ label, bg, rotate, top, left, delay }) => (
    <Box sx={{
        position: 'absolute', top, left,
        transform: `rotate(${rotate}deg)`,
        animation: `float 5s ease-in-out ${delay}s infinite`,
    }}>
        <Box sx={{
            background: bg, color: 'var(--ink)', border: '2px solid var(--ink)', boxShadow: 'var(--pop-shadow)',
            borderRadius: '999px', px: 2, py: 0.8, fontWeight: 800, fontSize: '0.9rem', whiteSpace: 'nowrap',
        }}>{label}</Box>
    </Box>
);

/**
 * Split-screen wrapper for sign-in and sign-up: a loud indigo panel with floating club stickers on the left
 * (collapses to a short banner on phones) and the form card on the right.
 */
export const AuthShell: React.FC<{ title: React.ReactNode; subtitle: string; children: React.ReactNode; wide?: boolean }> = ({ title, subtitle, children, wide }) => (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: { xs: 'column', md: 'row' } }}>
        {/* Hero */}
        <Box sx={{
            position: 'relative', overflow: 'hidden',
            flex: { md: '0 0 44%' },
            minHeight: { xs: 190, md: '100vh' },
            background: 'var(--indigo)',
            borderRight: { md: '2px solid var(--ink)' },
            borderBottom: { xs: '2px solid var(--ink)', md: 'none' },
            color: '#fff',
            p: { xs: 3, md: 6 },
            display: 'flex', flexDirection: 'column', justifyContent: { xs: 'flex-end', md: 'space-between' },
        }}>
            {/* shapes */}
            <Box sx={{ position: 'absolute', width: { xs: 130, md: 260 }, height: { xs: 130, md: 260 }, borderRadius: '50%', background: 'var(--sun)', border: '2px solid var(--ink)', right: { xs: -50, md: -80 }, top: { xs: -60, md: -70 } }} />
            <Box sx={{ position: 'absolute', width: 180, height: 180, borderRadius: '40px', background: 'var(--coral)', border: '2px solid var(--ink)', right: -60, bottom: -60, transform: 'rotate(18deg)', display: { xs: 'none', md: 'block' } }} />
            <Box sx={{ position: 'absolute', width: 90, height: 90, borderRadius: '50%', background: 'var(--mint)', border: '2px solid var(--ink)', left: '-30px', top: '42%', display: { xs: 'none', md: 'block' } }} />

            <Box sx={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 1.2 }}>
                <Box sx={{
                    width: 44, height: 44, borderRadius: '12px', background: 'var(--sun)', border: '2px solid var(--ink)',
                    boxShadow: 'var(--pop-shadow-sm)', display: 'grid', placeItems: 'center', transform: 'rotate(-6deg)',
                    fontFamily: 'var(--font-display)', fontWeight: 800, color: 'var(--ink)',
                }}>cc</Box>
                <Typography sx={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '1.4rem', color: '#fff' }}>ClubConnect</Typography>
            </Box>

            <Box sx={{ position: 'relative', display: { xs: 'none', md: 'block' }, height: 260 }}>
                <Sticker label="🤖 Robotics" bg="var(--sun)" rotate={-6} top="0%" left="4%" delay={0} />
                <Sticker label="💃 Dance crew" bg="var(--mint)" rotate={5} top="26%" left="38%" delay={0.8} />
                <Sticker label="🎤 Open mic" bg="var(--coral)" rotate={-3} top="54%" left="8%" delay={1.6} />
                <Sticker label="💻 Hack night" bg="#fff" rotate={7} top="76%" left="44%" delay={2.2} />
            </Box>

            <Box sx={{ position: 'relative', mt: { xs: 2, md: 0 } }}>
                <Typography sx={{ fontFamily: 'var(--font-display)', fontWeight: 800, color: '#fff', lineHeight: 1.05, fontSize: { xs: '1.7rem', md: '2.8rem' }, letterSpacing: '-0.03em' }}>
                    Every club on campus.<br />
                    <Box component="span" sx={{ color: 'var(--sun)' }}>One place.</Box>
                </Typography>
                <Typography sx={{ color: 'rgba(255,255,255,0.85)', mt: 1, display: { xs: 'none', md: 'block' }, maxWidth: 380 }}>
                    Join clubs in one tap, grab event seats before they go, and collect certificates for everything you show up to.
                </Typography>
            </Box>
        </Box>

        {/* Form */}
        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', p: { xs: 2, sm: 4 }, py: { xs: 3, md: 4 } }}>
            <Box sx={{
                width: '100%', maxWidth: wide ? 560 : 440, background: 'var(--bg-card)', border: '2px solid var(--ink)',
                boxShadow: 'var(--pop-shadow-lg)', borderRadius: '20px', p: { xs: 3, sm: 4.5 },
                animation: 'pop-in 0.45s cubic-bezier(0.2, 0.9, 0.3, 1.2) both',
            }}>
                <Typography variant="h4" sx={{ fontSize: { xs: '1.6rem', sm: '2rem' }, mb: 0.5 }}>{title}</Typography>
                <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.92rem', mb: 2.5 }}>{subtitle}</Typography>
                {children}
            </Box>
        </Box>
    </Box>
);
