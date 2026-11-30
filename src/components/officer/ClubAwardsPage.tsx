import React, { useEffect, useState } from 'react';
import { Alert, Box, CircularProgress, Tab, Tabs, Typography } from '@mui/material';
import { MilitaryTech, WorkspacePremium } from '@mui/icons-material';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Club } from '../../types';
import { clubRepository } from '../../repositories/clubRepository';
import { ClubCertificatesPage } from './ClubCertificatesPage';
import { ClubBadgesManager } from './ClubBadgesManager';

/** Club Manager Portal → Certificates & Badges: issue event certificates and award club badges. */
export const ClubAwardsPage: React.FC = () => {
    const { user } = useAuth();
    const [params, setParams] = useSearchParams();
    const tab = params.get('tab') === 'badges' ? 'badges' : 'certificates';
    const [club, setClub] = useState<Club | null | undefined>(undefined);

    useEffect(() => {
        if (!user) return;
        clubRepository.getClubsByOfficer(user.userId).then((c) => setClub(c[0] || null)).catch(() => setClub(null));
    }, [user]);

    return (
        <Box sx={{ maxWidth: 1250, mx: 'auto' }}>
            <Typography variant="h4" sx={{ fontWeight: 800 }}>Certificates & Badges</Typography>
            <Tabs value={tab} onChange={(_, v) => setParams(v === 'badges' ? { tab: 'badges' } : {}, { replace: true })} sx={{ mb: 2 }}>
                <Tab value="certificates" icon={<WorkspacePremium />} iconPosition="start" label="Certificates" />
                <Tab value="badges" icon={<MilitaryTech />} iconPosition="start" label="Badges" />
            </Tabs>
            {tab === 'certificates' ? <ClubCertificatesPage embedded /> : club === undefined ? <CircularProgress /> : !club || !user ? (
                <Alert severity="info">Your account isn't linked to a club yet.</Alert>
            ) : <ClubBadgesManager club={club} user={user} />}
        </Box>
    );
};
