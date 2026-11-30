import React from 'react';
import { Box, Button } from '@mui/material';
import { Google, Event as EventIcon } from '@mui/icons-material';
import { Event } from '../../types';
import { calendarService } from '../../services/calendarService';

/**
 * "Add to Google Calendar" link + ".ics" download (Apple/Outlook/any calendar app).
 * No Google API or sign-in needed, so it costs nothing.
 */
export const AddToCalendar: React.FC<{ event: Event; size?: 'small' | 'medium' }> = ({ event, size = 'small' }) => {
    if (!event?.startTime?.toDate || !event?.endTime?.toDate) return null;
    return (
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button
                size={size}
                variant="outlined"
                startIcon={<Google />}
                href={calendarService.generateGoogleCalendarUrl(event)}
                target="_blank"
                rel="noopener noreferrer"
                sx={{ textTransform: 'none' }}
            >
                Google Calendar
            </Button>
            <Button
                size={size}
                variant="outlined"
                startIcon={<EventIcon />}
                onClick={() => calendarService.downloadIcsFile(event)}
                sx={{ textTransform: 'none' }}
            >
                Apple / Outlook (.ics)
            </Button>
        </Box>
    );
};
