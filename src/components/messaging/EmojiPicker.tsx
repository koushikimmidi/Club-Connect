import React, { useState } from 'react';
import { Box, IconButton, Popover, Tooltip } from '@mui/material';
import { EmojiEmotionsOutlined } from '@mui/icons-material';

/** A small built-in emoji set (no extra download), grouped like a phone keyboard. */
const GROUPS: Array<{ label: string; icon: string; emojis: string[] }> = [
    { label: 'Smileys', icon: '😀', emojis: '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😋 😛 😜 🤪 😎 🤩 🥳 😏 😒 😞 😔 😟 😕 🙁 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤯 😳 🥵 🥶 😱 😨 😰 😥 🤗 🤔 🤭 🤫 😶 😐 😑 😬 🙄 😯 😴 🤤 😪 😵 🤐 🥴 🤢 🤮 🤧 😷 🤒 🤕'.split(' ') },
    { label: 'Gestures', icon: '👍', emojis: '👍 👎 👌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💪 🦾 🫶 👀 🧠 🫡'.split(' ') },
    { label: 'Hearts', icon: '❤️', emojis: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💯 ✨ 🔥 ⭐ 🌟 💫 ⚡ 💥 🎉 🎊'.split(' ') },
    { label: 'Campus', icon: '🎓', emojis: '🎓 📚 📖 ✏️ 📝 📅 📌 📎 💻 🖥️ 📱 🎤 🎧 🎸 🎹 🥁 🎨 🎭 🎬 📷 🏆 🥇 🥈 🥉 🏅 ⚽ 🏀 🏏 🏸 🎯 🎮 🤖 🚀 💡 🔔 📣 ✅ ❌ ⏰ ☕ 🍕 🍔 🍩 🎂'.split(' ') },
];

/** Quick reactions shown when you react to a message. */
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/** Emoji button + popover grid. Calls onPick with the chosen emoji. */
export const EmojiPicker: React.FC<{ onPick: (emoji: string) => void; size?: 'small' | 'medium' }> = ({ onPick, size = 'medium' }) => {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const [tab, setTab] = useState(0);
    return (
        <>
            <Tooltip title="Emoji">
                <IconButton aria-label="Add emoji" size={size} onClick={(e) => setAnchor(e.currentTarget)}>
                    <EmojiEmotionsOutlined fontSize={size === 'small' ? 'small' : 'medium'} />
                </IconButton>
            </Tooltip>
            <Popover
                open={!!anchor}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
                anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
                transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                slotProps={{ paper: { sx: { border: '1px solid var(--line-strong)', borderRadius: '14px', boxShadow: 'var(--pop-shadow)', background: 'var(--bg-card)', width: 300 } } }}
            >
                <Box sx={{ display: 'flex', borderBottom: '1.5px solid var(--border-light)' }}>
                    {GROUPS.map((g, i) => (
                        <Box key={g.label} role="button" tabIndex={0} aria-label={g.label} title={g.label}
                            onClick={() => setTab(i)} onKeyDown={(e) => { if (e.key === 'Enter') setTab(i); }}
                            sx={{ flex: 1, textAlign: 'center', py: 0.8, cursor: 'pointer', fontSize: '1.15rem', borderBottom: tab === i ? '3px solid var(--indigo)' : '3px solid transparent' }}>
                            {g.icon}
                        </Box>
                    ))}
                </Box>
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 0.3, p: 1, maxHeight: 220, overflowY: 'auto' }}>
                    {GROUPS[tab].emojis.map((em) => (
                        <Box key={em} component="button" type="button" aria-label={em} onClick={() => onPick(em)}
                            sx={{ border: 'none', background: 'transparent', fontSize: '1.35rem', lineHeight: 1.4, cursor: 'pointer', borderRadius: '8px', p: 0, '&:hover': { background: 'var(--sun-soft)' } }}>
                            {em}
                        </Box>
                    ))}
                </Box>
            </Popover>
        </>
    );
};
