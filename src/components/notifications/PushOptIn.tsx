import React, { useEffect, useState } from 'react';
import { Alert, Button } from '@mui/material';
import { NotificationsActive } from '@mui/icons-material';
import { enablePush, getPushState, PushState } from '../../services/pushService';

/** "Turn on notifications" banner. Hidden once enabled, or if push isn't available. */
export const PushOptIn: React.FC = () => {
    const [state, setState] = useState<PushState | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        getPushState().then(setState);
    }, []);

    if (!state || state === 'unsupported' || state === 'not-configured') return null;

    if (state === 'granted') return null;

    if (state === 'denied') {
        return (
            <Alert severity="info" sx={{ mb: 3 }}>
                Notifications are blocked for this site. To get event reminders, allow notifications in your browser's site settings.
            </Alert>
        );
    }

    const turnOn = async () => {
        setBusy(true);
        setError('');
        try {
            setState(await enablePush());
        } catch (e: any) {
            setError(e?.message || 'Could not turn on notifications.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Alert
            severity="info"
            icon={<NotificationsActive />}
            sx={{ mb: 3, alignItems: 'center' }}
            action={
                <Button color="inherit" size="small" variant="outlined" disabled={busy} onClick={turnOn} sx={{ textTransform: 'none' }}>
                    {busy ? 'Turning on…' : 'Turn on'}
                </Button>
            }
        >
            Get reminders before your events and alerts when you move off a waitlist.
            {error && <><br /><strong>{error}</strong></>}
        </Alert>
    );
};
