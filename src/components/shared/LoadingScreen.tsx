import React from 'react';
import { Box } from '@mui/material';
import { PageLoader } from './PageLoader';

/** Shown while the app starts (before the sidebar exists): the app loader centred in the window. */
export const LoadingScreen: React.FC = () => (
    <Box sx={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-deep, var(--paper))', zIndex: 1 }}>
        <PageLoader label="ClubConnect" minHeight="auto" />
    </Box>
);
