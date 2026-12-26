import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Box, Button } from '@mui/material';
import { AssignmentOutlined, LockOutlined } from '@mui/icons-material';
import { useAuth } from '../../context/AuthContext';
import { useFormList, useNow } from '../../services/formsService';
import { closedOn, formState } from '../../utils/formLogic';
import { useAnswered } from './FormsPage';
import { timingText } from './FormBits';

const SEEN_KEY = 'cc_forms_closed_seen';
const CLOSED_FOR_MS = 3 * 86_400_000;

/** On the student's and the club manager's dashboard: forms to fill in, and forms that closed in the last three days. */
export const FormsNotice: React.FC = () => {
    const { user } = useAuth();
    const { forms } = useFormList();
    const now = useNow(15_000);
    const [seen, setSeen] = useState<string[]>(() => {
        try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { return []; }
    });
    const open = (forms || []).filter((f) => formState(f, now) === 'OPEN').slice(0, 5);
    const answered = useAnswered(open, user?.userId);
    const todo = open.filter((f) => answered[f.id] === false);
    // The closing time is part of the key, so a form that is reopened and closed again is announced again.
    const closed = (forms || [])
        .map((f) => ({ ...f, on: closedOn(f, now) || 0, key: `${f.id}:${closedOn(f, now)}` }))
        .filter((f) => now - f.on < CLOSED_FOR_MS && !seen.includes(f.key)).slice(0, 3);
    if (!todo.length && !closed.length) return null;

    const dismiss = (key: string) => {
        const next = [...seen, key].slice(-60);
        setSeen(next);
        try { localStorage.setItem(SEEN_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    };
    const button = (to: string, label: string) => <Button component={Link} to={to} size="small" variant="outlined" sx={{ whiteSpace: 'nowrap' }}>{label}</Button>;
    return (
        <Box sx={{ mb: 3, display: 'flex', flexDirection: 'column', gap: 1 }}>
            {todo.slice(0, 3).map((f) => (
                <Alert key={f.id} severity="info" icon={<AssignmentOutlined />} action={button(`/forms/${f.id}`, 'Fill in')} sx={{ alignItems: 'center' }}>
                    <strong>{f.title}</strong> is waiting for your answers.{f.endAt ? ` ${timingText(f, now)}.` : ''}
                </Alert>
            ))}
            {todo.length > 3 && <Box>{button('/forms', `See all ${todo.length} forms`)}</Box>}
            {closed.map((f) => (
                <Alert key={f.key} severity="warning" icon={<LockOutlined />} onClose={() => dismiss(f.key)}>
                    <strong>{f.title}</strong> has been closed and no longer accepts responses.{f.closedMessage ? ` ${f.closedMessage}` : ''}{' '}
                    <Link to={`/forms/${f.id}`}>Open</Link>
                </Alert>
            ))}
        </Box>
    );
};
