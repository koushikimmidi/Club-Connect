import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { reportError } from '../../services/errorReporter';

interface State {
    hasError: boolean;
    isChunkError: boolean;
}

/** Catches render crashes: shows a friendly screen instead of a blank page and logs the error. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
    state: State = { hasError: false, isChunkError: false };

    static getDerivedStateFromError(error: Error): State {
        // After a new deploy, an open tab may request old page files that no longer exist.
        const isChunkError = /dynamically imported module|Loading chunk|Importing a module script failed/i.test(error?.message || '');
        return { hasError: true, isChunkError };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        if (!this.state.isChunkError) reportError(error, `render:${(info.componentStack || '').split('\n')[1]?.trim().slice(0, 50) || 'unknown'}`);
    }

    render() {
        if (!this.state.hasError) return this.props.children;
        return (
            <Box sx={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 3, textAlign: 'center' }}>
                <Box>
                    <Typography variant="h5" sx={{ fontWeight: 800, mb: 1 }}>
                        {this.state.isChunkError ? 'ClubConnect was updated' : 'Something went wrong'}
                    </Typography>
                    <Typography sx={{ color: 'var(--text-muted)', mb: 3 }}>
                        {this.state.isChunkError
                            ? 'Reload to get the latest version.'
                            : "We've been notified. Reloading usually fixes it."}
                    </Typography>
                    <Button variant="contained" onClick={() => window.location.reload()} sx={{ textTransform: 'none' }}>Reload</Button>
                    <Button onClick={() => { window.location.href = '/dashboard'; }} sx={{ textTransform: 'none', ml: 1 }}>Go to dashboard</Button>
                </Box>
            </Box>
        );
    }
}
