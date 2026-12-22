// ClubSettings.tsx
import { AIWriteButton } from '../shared/AIWriteButton';
import React, { useState, useEffect, useRef } from 'react';
import {
    Settings,
    Save,
    Undo,
    Tune,
    Notifications,
    Palette,
    People,
    EventAvailable,
    Warning,
    Delete,
    Upload,
    CheckCircle,
    ErrorOutline,
    PhotoLibrary,
    Add,
    HelpOutline,
    Language,
    Instagram,
    LinkedIn,
    Email,
    StarBorder,
    AutoFixHigh,
    Visibility,
    Close,
} from '@mui/icons-material';
import { Modal, Box, Typography, IconButton } from '@mui/material';
import './ClubSettings.css';
import { useDarkMode } from '../shared/ThemeSync';

import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { clubRepository } from '../../repositories/clubRepository';
import { userRepository } from '../../repositories/userRepository';
import { auditRepository } from '../../repositories/auditRepository';
import { eventRepository } from '../../repositories/eventRepository';
import { uploadImage } from '../../services/uploadService';
import { arrayUnion, Timestamp } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import { Club, ClubRole, User, UserRole, ClubShowcase, PastEventGalleryItem, ClubHighlight, ClubFaq, Event } from '../../types';

interface ClubSettingsData {
    name: string;
    description: string;
    category: string;
    visibility: string;
    logo: string;
    primaryColor: string;
    darkMode: boolean;
    notifications: {
        email: boolean;
        push: boolean;
        eventReminders: boolean;
        newMembers: boolean;
    };
    membership: {
        rolesEnabled: boolean;
        maxMembers: number;
    };
    events: {
        creationLevel: string;
        rsvpRequired: boolean;
        defaultVisibility: string;
        capacityWarning: boolean;
    };
}

const defaultClubSettings: ClubSettingsData = {
    name: "Computer Science Club",
    description: "The official club for computer science students at our university. We organize hackathons, workshops, and networking events.",
    category: "Technology",
    visibility: "public",
    logo: "https://via.placeholder.com/300",
    primaryColor: "#A3133F",
    darkMode: false,
    notifications: {
        email: true,
        push: true,
        eventReminders: true,
        newMembers: true
    },
    membership: {
        rolesEnabled: true,
        maxMembers: 0
    },
    events: {
        creationLevel: "officers",
        rsvpRequired: true,
        defaultVisibility: "public",
        capacityWarning: true
    }
};

export const ClubSettings: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();
    const navigate = useNavigate();

    // Tab state ('general' | 'showcase' | 'danger')
    const [activeTab, setActiveTab] = useState<'general' | 'showcase' | 'danger'>('showcase');
    const [previewOpen, setPreviewOpen] = useState(false);

    // Showcase builder state
    const [tempShowcase, setTempShowcase] = useState<ClubShowcase>({
        bannerUrl: 'https://images.unsplash.com/photo-1523580494863-6f3031224c94?auto=format&fit=crop&q=80&w=1200',
        tagline: 'Empowering Innovation & Excellence across Campus',
        aboutRichText: 'Welcome to our club! We bring together passionate students, organize hackathons, host hands-on workshops, and connect you with top industry opportunities.',
        whyJoinUs: [
            'Hands-on technical bootcamps & peer mentorship',
            'Exclusive access to hackathons, competitions & grants',
            'Networking opportunities with alumni & industry leaders',
            'Leadership roles and official university certificates'
        ],
        highlights: [
            { id: '1', label: 'Active Members', value: '250+' },
            { id: '2', label: 'Events Hosted', value: '18+' },
            { id: '3', label: 'National Awards', value: '5' }
        ],
        pastEventsGallery: [
            {
                id: '1',
                title: 'Annual Campus Hackathon 2025',
                imageUrl: 'https://images.unsplash.com/photo-1531482615713-2afd69097998?auto=format&fit=crop&q=80&w=800',
                date: 'Nov 2025',
                description: '300+ student developers gathered for a 24-hour coding sprint.'
            },
            {
                id: '2',
                title: 'Industry Leadership Workshop',
                imageUrl: 'https://images.unsplash.com/photo-1515187029135-18ee286d815b?auto=format&fit=crop&q=80&w=800',
                date: 'Oct 2025',
                description: 'Keynote panel featuring tech leads from top engineering companies.'
            }
        ],
        socialLinks: {
            instagram: 'https://instagram.com',
            linkedin: 'https://linkedin.com',
            website: 'https://clubconnect.edu',
            discord: '',
            email: 'club-contact@university.edu'
        },
        faqs: [
            { id: '1', question: 'Who is eligible to join?', answer: 'All registered students regardless of year or department are welcome to join!' },
            { id: '2', question: 'Are there any membership fees?', answer: 'Basic membership is completely free. Special event workshops may have optional swag tickets.' }
        ]
    });

    // Form helper states for showcase additions
    const [newGalleryDesc, setNewGalleryDesc] = useState('');

    // New states for past event photo selector
    const [pastEvents, setPastEvents] = useState<Event[]>([]);
    const [selectedEventId, setSelectedEventId] = useState('');
    const [galleryFile, setGalleryFile] = useState<File | null>(null);
    const [galleryPhotos, setGalleryPhotos] = useState<File[]>([]);
    const [galleryProgress, setGalleryProgress] = useState('');
    const [uploadingGallery, setUploadingGallery] = useState(false);

    const [newHighlightVal, setNewHighlightVal] = useState('');
    const [newHighlightLabel, setNewHighlightLabel] = useState('');

    const [newBenefitText, setNewBenefitText] = useState('');

    const [newFaqQ, setNewFaqQ] = useState('');
    const [newFaqA, setNewFaqA] = useState('');

    // Club state
    const [club, setClub] = useState<Club | null>(null);
    const [clubMembers, setClubMembers] = useState<User[]>([]);
    const [loadingClub, setLoadingClub] = useState(true);
    const [saving, setSaving] = useState(false);
    
    // Core settings states
    const [settings, setSettings] = useState<ClubSettingsData>(defaultClubSettings);
    const [tempSettings, setTempSettings] = useState<ClubSettingsData>(defaultClubSettings);
    
    // UI states
    const [transferModalOpen, setTransferModalOpen] = useState(false);
    const [deleteModalOpen, setDeleteModalOpen] = useState(false);
    const [confirmDeleteText, setConfirmDeleteText] = useState('');
    const [deleteReason, setDeleteReason] = useState('');
    const [newPresident, setNewPresident] = useState('');
    const [transferMessage, setTransferMessage] = useState('');
    const [showWarningText, setShowWarningText] = useState(false);
    const [showConfirmationSteps, setShowConfirmationSteps] = useState(false);
    const [shakeInput, setShakeInput] = useState(false);
    
    // Alert state
    const [alert, setAlert] = useState<{ show: boolean; message: string; type: 'success' | 'error' }>({
        show: false,
        message: '',
        type: 'success'
    });

    // Load settings from Firebase
    useEffect(() => {
        if (!user) return;
        
        const loadClubAndMembers = async () => {
            try {
                setLoadingClub(true);
                const officerClubs = await clubRepository.getClubsByOfficer(user.userId);
                let activeClub: any = officerClubs[0];
                
                // Fallback for admins: manage first club if not an officer of any
                if (!activeClub && user.role === UserRole.ADMINISTRATOR) {
                    const allClubs = await clubRepository.getAllClubs();
                    activeClub = allClubs[0] as any;
                }
                
                if (activeClub) {
                    setClub(activeClub);
                    
                    const fetchedSettings: ClubSettingsData = {
                        name: activeClub.name || '',
                        description: activeClub.description || '',
                        category: activeClub.category || '',
                        visibility: activeClub.visibility || 'public',
                        logo: activeClub.logo || activeClub.photoUrl || "https://via.placeholder.com/300",
                        primaryColor: activeClub.primaryColor || "#A3133F",
                        darkMode: activeClub.darkMode || false,
                        notifications: {
                            email: activeClub.notifications?.email ?? true,
                            push: activeClub.notifications?.push ?? true,
                            eventReminders: activeClub.notifications?.eventReminders ?? true,
                            newMembers: activeClub.notifications?.newMembers ?? true,
                        },
                        membership: {
                            rolesEnabled: activeClub.membership?.rolesEnabled ?? true,
                            maxMembers: activeClub.membership?.maxMembers ?? 0,
                        },
                        events: {
                            creationLevel: activeClub.events?.creationLevel ?? "officers",
                            rsvpRequired: activeClub.events?.rsvpRequired ?? true,
                            defaultVisibility: activeClub.events?.defaultVisibility ?? "public",
                            capacityWarning: activeClub.events?.capacityWarning ?? true,
                        }
                    };
                    
                    setSettings(fetchedSettings);
                    setTempSettings(fetchedSettings);

                    if (activeClub.showcase) {
                        setTempShowcase({
                            bannerUrl: activeClub.showcase.bannerUrl || '',
                            tagline: activeClub.showcase.tagline || '',
                            aboutRichText: activeClub.showcase.aboutRichText || '',
                            whyJoinUs: activeClub.showcase.whyJoinUs || [],
                            highlights: activeClub.showcase.highlights || [],
                            pastEventsGallery: activeClub.showcase.pastEventsGallery || [],
                            socialLinks: activeClub.showcase.socialLinks || { instagram: '', linkedin: '', website: '', discord: '', email: '' },
                            faqs: activeClub.showcase.faqs || []
                        });
                    }
                    
                    // Fetch club events for past events selection
                    try {
                        const clubEvents = await eventRepository.getEventsByClub(activeClub.clubId);
                        const now = new Date();
                        const past = clubEvents.filter(e => 
                            e.status === 'COMPLETED' || 
                            (e.endTime && e.endTime.toDate() < now) || 
                            (!e.endTime && e.startTime && e.startTime.toDate() < now)
                        );
                        setPastEvents(past);
                    } catch (eventErr) {
                        console.error("Error fetching club events in settings:", eventErr);
                    }

                    // Sync to local storage for appearance consistency across components
                    localStorage.setItem('clubSettings', JSON.stringify(fetchedSettings));

                    // Fetch club members details
                    const memberUsers = await Promise.all((activeClub.memberIds || []).map(async (id: string) => {
                        try {
                            return await userRepository.getUserById(id);
                        } catch {
                            return null;
                        }
                    })).then(results => results.filter((u): u is User => u !== null));
                    setClubMembers(memberUsers);
                }
            } catch (err) {
                console.error("Failed to load club and members:", err);
            } finally {
                setLoadingClub(false);
            }
        };
        
        loadClubAndMembers();
    }, [user]);

    // Dark mode is a site-wide personal setting (whole app), not a per-club one.
    const [isDark, setDark] = useDarkMode();

    // Handle primary color change
    const handleColorSelect = (color: string) => {
        setTempSettings(prev => ({ ...prev, primaryColor: color }));
    };

    // Handle image file upload
    const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (event) => {
                if (event.target?.result) {
                    setTempSettings(prev => ({ ...prev, logo: event.target!.result as string }));
                }
            };
            reader.readAsDataURL(file);
        }
    };

    // Save changes to Firebase
    const handleSaveChanges = async () => {
        if (!club || !user) return;
        
        try {
            setSaving(true);
            let logoUrl = tempSettings.logo;

            // Upload logo if it's base64 encoded
            if (tempSettings.logo && tempSettings.logo.startsWith('data:')) {
                try {
                    const response = await fetch(tempSettings.logo);
                    const blob = await response.blob();
                    const uploaded = await uploadImage(blob, `clubs/${club.clubId}`, { maxDimension: 512 });
                    logoUrl = uploaded.url;
                } catch (err) {
                    console.error("Error uploading logo to storage:", err);
                    triggerAlert("Failed to upload club logo.", "error");
                    setSaving(false);
                    return;
                }
            }

            const updates = {
                name: tempSettings.name,
                description: tempSettings.description,
                category: tempSettings.category,
                visibility: tempSettings.visibility,
                logo: logoUrl,
                primaryColor: tempSettings.primaryColor,
                darkMode: tempSettings.darkMode,
                notifications: tempSettings.notifications,
                membership: tempSettings.membership,
                events: tempSettings.events,
                showcase: tempShowcase
            };

            // Write to Firestore database directly
            await clubRepository.updateClub(club.clubId, updates);
            
            // Log audit record
            await auditRepository.logAction({
                userId: user.userId,
                action: 'UPDATE_CLUB_SETTINGS',
                resourceType: 'CLUB',
                resourceId: club.clubId,
                details: `Updated club settings for ${tempSettings.name}`,
                timestamp: Timestamp.now()
            });

            // Update local state and sync storage
            const updatedSettings = { ...tempSettings, logo: logoUrl };
            setSettings(updatedSettings);
            setTempSettings(updatedSettings);
            localStorage.setItem('clubSettings', JSON.stringify(updatedSettings));
            
            showToast("Club settings saved successfully!", "success");
            triggerAlert("Settings saved successfully!", "success");
        } catch (err: any) {
            console.error("Error saving settings:", err);
            showToast(err.message || "Failed to save settings.", "error");
            triggerAlert(err.message || "Failed to save settings.", "error");
        } finally {
            setSaving(false);
        }
    };

    // Reset to defaults
    const handleResetDefaults = () => {
        setTempSettings({ ...defaultClubSettings });
        triggerAlert("Settings reset to defaults. Make sure to click Save Changes to apply.", "success");
    };

    // Trigger alert banner
    const triggerAlert = (message: string, type: 'success' | 'error') => {
        setAlert({ show: true, message, type });
        setTimeout(() => {
            setAlert(prev => ({ ...prev, show: false }));
        }, 4000);
    };

    // Transfer ownership
    const handleTransferOwnership = async () => {
        if (!newPresident || !club || !user) {
            triggerAlert("Please select a member to transfer ownership to.", "error");
            return;
        }
        
        try {
            setSaving(true);
            const updates: any = {
                managerId: newPresident,
                officerIds: arrayUnion(newPresident),
                memberIds: arrayUnion(newPresident)
            };
            updates[`memberRoles.${newPresident}`] = ClubRole.PRESIDENT;
            updates[`memberRoles.${user.userId}`] = ClubRole.MEMBER;
            
            await clubRepository.updateClub(club.clubId, updates);

            // Audit log
            await auditRepository.logAction({
                userId: user.userId,
                action: 'TRANSFER_CLUB_OWNERSHIP',
                resourceType: 'CLUB',
                resourceId: club.clubId,
                details: `Transferred presidency of club "${club.name}" to ${newPresident}. Message: ${transferMessage || 'None'}`,
                timestamp: Timestamp.now()
            });

            const selectedUser = clubMembers.find(m => m.userId === newPresident);
            const name = selectedUser ? `${selectedUser.profile?.firstName || ''} ${selectedUser.profile?.lastName || ''}`.trim() : 'Selected Member';

            showToast(`Presidency transferred to ${name} successfully!`, "success");
            triggerAlert(`Ownership of "${tempSettings.name}" has been transferred to ${name} successfully!`, "success");
            
            setTransferModalOpen(false);
            setNewPresident('');
            setTransferMessage('');

            // Redirect back to dashboard since user is no longer president
            setTimeout(() => {
                navigate('/dashboard');
            }, 2000);
        } catch (err: any) {
            console.error("Error transferring presidency:", err);
            triggerAlert(err.message || "Failed to transfer ownership.", "error");
        } finally {
            setSaving(false);
        }
    };

    // Delete club
    const handleDeleteClub = async () => {
        if (!club || !user) return;

        if (confirmDeleteText !== settings.name) {
            setShakeInput(true);
            setTimeout(() => setShakeInput(false), 500);
            triggerAlert("Confirmation text does not match the club name.", "error");
            return;
        }

        try {
            setSaving(true);
            await clubRepository.deleteClub(club.clubId);

            // Audit log
            await auditRepository.logAction({
                userId: user.userId,
                action: 'DELETE_CLUB',
                resourceType: 'CLUB',
                resourceId: club.clubId,
                details: `Permanently deleted club "${club.name}". Reason: ${deleteReason || 'None'}`,
                timestamp: Timestamp.now()
            });

            showToast(`Club "${settings.name}" deleted successfully.`, "success");
            triggerAlert(`Club "${settings.name}" has been permanently deleted.`, "success");
            
            setDeleteModalOpen(false);
            setConfirmDeleteText('');
            setDeleteReason('');
            setShowConfirmationSteps(false);

            setTimeout(() => {
                navigate('/dashboard');
            }, 2000);
        } catch (err: any) {
            console.error("Error deleting club:", err);
            triggerAlert(err.message || "Failed to delete club.", "error");
        } finally {
            setSaving(false);
        }
    };

    // Showcase helper handlers
    /** Saves the gallery straight away so uploaded photos are never lost if the page is closed before "Save". */
    const persistGallery = async (gallery: PastEventGalleryItem[]) => {
        setTempShowcase(prev => ({ ...prev, pastEventsGallery: gallery }));
        if (club) await clubRepository.updateClub(club.clubId, { 'showcase.pastEventsGallery': gallery });
    };

    const handleAddGalleryItem = async () => {
        if (!club) return;
        if (!selectedEventId) {
            triggerAlert("Please choose one of your club's past events.", "error");
            return;
        }
        const targetEvent = pastEvents.find(e => e.eventId === selectedEventId);
        if (!targetEvent) {
            triggerAlert("Selected event not found.", "error");
            return;
        }
        const existing = (tempShowcase.pastEventsGallery || []).find(g => g.id === selectedEventId);
        if (!galleryFile && !existing) {
            triggerAlert("Add a cover photo for this event first.", "error");
            return;
        }
        if (!galleryFile && galleryPhotos.length === 0 && !newGalleryDesc.trim()) {
            triggerAlert("Choose a cover photo or some event photos to upload.", "error");
            return;
        }

        try {
            setUploadingGallery(true);
            const folder = `clubs/${club.clubId}/events/${selectedEventId}`;
            const total = (galleryFile ? 1 : 0) + galleryPhotos.length;
            let done = 0;
            const tick = () => setGalleryProgress(`Uploading ${Math.min(done + 1, total)} of ${total}...`);
            let coverUrl = existing?.imageUrl || '';
            if (galleryFile) {
                tick();
                coverUrl = (await uploadImage(galleryFile, folder)).url;
                done++;
            }
            const photoUrls: string[] = [];
            for (const f of galleryPhotos) {
                tick();
                photoUrls.push((await uploadImage(f, folder)).url);
                done++;
            }

            const eventDate = targetEvent.startTime
                ? targetEvent.startTime.toDate().toLocaleDateString('default', { month: 'short', year: 'numeric' })
                : 'Recent';
            const photos = [...(existing?.photos || []), ...photoUrls].slice(0, 60);
            const item: PastEventGalleryItem = {
                id: selectedEventId,
                title: targetEvent.name,
                imageUrl: coverUrl,
                photos,
                date: eventDate,
                description: newGalleryDesc.trim() || existing?.description || ''
            };
            const gallery = [...(tempShowcase.pastEventsGallery || [])];
            const index = gallery.findIndex(g => g.id === selectedEventId);
            if (index > -1) gallery[index] = item; else gallery.push(item);
            await persistGallery(gallery);

            setGalleryFile(null);
            setGalleryPhotos([]);
            setNewGalleryDesc('');
            ['galleryFileInput', 'galleryPhotosInput'].forEach(id => {
                const el = document.getElementById(id) as HTMLInputElement | null;
                if (el) el.value = '';
            });
            triggerAlert(`Saved: the ${targetEvent.name} gallery now has ${1 + photos.length} photo(s). Students can see it on your club page.`, "success");
        } catch (err: any) {
            console.error("Error uploading gallery image:", err);
            triggerAlert(err.message || "Failed to upload photo.", "error");
        } finally {
            setUploadingGallery(false);
            setGalleryProgress('');
        }
    };

    // Delete asks "Delete this event? Yes / No" on the card itself (browser pop-ups can be blocked).
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const galleryRef = useRef<PastEventGalleryItem[] | undefined>(tempShowcase.pastEventsGallery);
    galleryRef.current = tempShowcase.pastEventsGallery;
    const [cardBusy, setCardBusy] = useState<{ id: string; text: string } | null>(null);

    const handleRemoveGalleryItem = async (id: string) => {
        const item = (tempShowcase.pastEventsGallery || []).find(g => g.id === id);
        setConfirmDeleteId(null);
        try {
            await persistGallery((tempShowcase.pastEventsGallery || []).filter(g => g.id !== id));
            triggerAlert(`Removed ${item?.title || 'the event'} from the gallery.`, 'success');
        } catch (e: any) { triggerAlert(e?.message || 'Could not update the gallery.', 'error'); }
    };

    /** "Add photos" on a gallery card: pick photos and upload them straight into that event's gallery. */
    const handleAddPhotosToItem = async (id: string, files: FileList | null) => {
        const list = Array.from(files || []).filter(f => f.type.startsWith('image/'));
        if (!club || list.length === 0) return;
        const item = (tempShowcase.pastEventsGallery || []).find(g => g.id === id);
        if (!item) return;
        const room = 60 - (item.photos || []).length;
        if (room <= 0) { triggerAlert('This event already has the maximum of 60 photos.', 'error'); return; }
        const picked = list.slice(0, room);
        try {
            const urls: string[] = [];
            for (let i = 0; i < picked.length; i++) {
                setCardBusy({ id, text: `Uploading ${i + 1} of ${picked.length}...` });
                urls.push((await uploadImage(picked[i], `clubs/${club.clubId}/events/${id}`)).url);
            }
            // Use the latest list (it may have changed while the photos were uploading).
            const latest = galleryRef.current || [];
            await persistGallery(latest.map(g => g.id === id ? { ...g, photos: [...(g.photos || []), ...urls].slice(0, 60) } : g));
            triggerAlert(`Added ${urls.length} photo(s) to ${item.title}.`, 'success');
            if (list.length > picked.length) triggerAlert(`Only ${picked.length} photo(s) were added: an event can have up to 60.`, 'error');
        } catch (e: any) {
            console.error('Gallery upload failed:', e);
            triggerAlert(e?.message || 'Upload failed.', 'error');
        } finally {
            setCardBusy(null);
        }
    };

    const handleRemoveGalleryPhoto = async (id: string, url: string) => {
        try {
            await persistGallery((tempShowcase.pastEventsGallery || []).map(g => g.id === id ? { ...g, photos: (g.photos || []).filter(p => p !== url) } : g));
        } catch (e: any) { triggerAlert(e?.message || 'Could not update the gallery.', 'error'); }
    };

    const handleMakeCover = async (id: string, url: string) => {
        try {
            await persistGallery((tempShowcase.pastEventsGallery || []).map(g => g.id === id
                ? { ...g, imageUrl: url, photos: [g.imageUrl, ...(g.photos || []).filter(p => p !== url)].filter(Boolean) }
                : g));
        } catch (e: any) { triggerAlert(e?.message || 'Could not update the gallery.', 'error'); }
    };

    const handleAddHighlight = () => {
        if (!newHighlightVal.trim() || !newHighlightLabel.trim()) {
            triggerAlert("Please enter both a metric value (e.g. 500+) and a label.", "error");
            return;
        }
        const newItem: ClubHighlight = {
            id: Date.now().toString(),
            value: newHighlightVal.trim(),
            label: newHighlightLabel.trim()
        };
        setTempShowcase(prev => ({
            ...prev,
            highlights: [...(prev.highlights || []), newItem]
        }));
        setNewHighlightVal('');
        setNewHighlightLabel('');
    };

    const handleRemoveHighlight = (id: string) => {
        setTempShowcase(prev => ({
            ...prev,
            highlights: (prev.highlights || []).filter(h => h.id !== id)
        }));
    };

    const handleAddBenefit = () => {
        if (!newBenefitText.trim()) return;
        setTempShowcase(prev => ({
            ...prev,
            whyJoinUs: [...(prev.whyJoinUs || []), newBenefitText.trim()]
        }));
        setNewBenefitText('');
    };

    const handleRemoveBenefit = (idx: number) => {
        setTempShowcase(prev => ({
            ...prev,
            whyJoinUs: (prev.whyJoinUs || []).filter((_, i) => i !== idx)
        }));
    };

    const handleAddFaq = () => {
        if (!newFaqQ.trim() || !newFaqA.trim()) {
            triggerAlert("Please enter both a question and an answer.", "error");
            return;
        }
        const newFaq: ClubFaq = {
            id: Date.now().toString(),
            question: newFaqQ.trim(),
            answer: newFaqA.trim()
        };
        setTempShowcase(prev => ({
            ...prev,
            faqs: [...(prev.faqs || []), newFaq]
        }));
        setNewFaqQ('');
        setNewFaqA('');
    };

    const handleRemoveFaq = (id: string) => {
        setTempShowcase(prev => ({
            ...prev,
            faqs: (prev.faqs || []).filter(f => f.id !== id)
        }));
    };

    if (loadingClub) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '60vh', color: 'var(--accent-text)' }}>
                <h3>Loading settings from Firebase...</h3>
            </div>
        );
    }

    if (!club) {
        return (
            <div style={{ padding: '2rem', textAlign: 'center' }}>
                <h3>No active club settings available.</h3>
                <p>You must be a club manager or administrator to configure club settings.</p>
            </div>
        );
    }

    return (
        <div className={`club-settings-wrapper ${isDark ? 'dark-mode' : ''}`}>
            
            {/* Save Confirmation Toast Alert */}
            {alert.show && (
                <div className={`custom-alert-banner ${alert.type}`}>
                    <div className="custom-alert-content">
                        {alert.type === 'success' ? <CheckCircle fontSize="small" /> : <ErrorOutline fontSize="small" />}
                        <span>{alert.message}</span>
                    </div>
                    <button className="custom-alert-close" onClick={() => setAlert(prev => ({ ...prev, show: false }))}>&times;</button>
                </div>
            )}

            {/* Header Area */}
            <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '25px' }}>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: 0, color: 'var(--accent-text)', fontSize: '22px' }}>
                    <Settings /> Club Settings — {club.name}
                </h2>
                <div className="btn-group">
                    <button className="btn-custom primary" onClick={handleSaveChanges} disabled={saving}>
                        <Save fontSize="small" /> {saving ? 'Saving...' : 'Save Changes'}
                    </button>
                    <button className="btn-custom secondary" onClick={handleResetDefaults} disabled={saving}>
                        <Undo fontSize="small" /> Reset Defaults
                    </button>
                </div>
            </div>

            {/* Sub-Navigation Tabs */}
            <div style={{ display: 'flex', gap: '12px', marginBottom: '24px', borderBottom: '1px solid var(--border-light)', paddingBottom: '12px', flexWrap: 'wrap' }}>
                <button
                    onClick={() => setActiveTab('showcase')}
                    style={{
                        display: 'flex', alignItems: 'center', gap: '8px',
                        padding: '10px 20px', borderRadius: '8px', border: 'none',
                        fontWeight: 600, fontSize: '0.88rem', cursor: 'pointer',
                        backgroundColor: activeTab === 'showcase' ? 'var(--primary)' : 'var(--paper-deep)',
                        color: activeTab === 'showcase' ? '#ffffff' : 'var(--text-secondary)',
                        boxShadow: activeTab === 'showcase' ? '0 4px 12px rgba(163, 19, 63,0.25)' : 'none',
                        transition: 'all 0.2s ease'
                    }}
                >
                    <AutoFixHigh fontSize="small" /> Public Showcase & Page Builder
                </button>

                <button
                    onClick={() => setActiveTab('general')}
                    style={{
                        display: 'flex', alignItems: 'center', gap: '8px',
                        padding: '10px 20px', borderRadius: '8px', border: 'none',
                        fontWeight: 600, fontSize: '0.88rem', cursor: 'pointer',
                        backgroundColor: activeTab === 'general' ? 'var(--primary)' : 'var(--paper-deep)',
                        color: activeTab === 'general' ? '#ffffff' : 'var(--text-secondary)',
                        transition: 'all 0.2s ease'
                    }}
                >
                    <Tune fontSize="small" /> General Club Settings
                </button>

                <button
                    onClick={() => setActiveTab('danger')}
                    style={{
                        display: 'flex', alignItems: 'center', gap: '8px',
                        padding: '10px 20px', borderRadius: '8px', border: 'none',
                        fontWeight: 600, fontSize: '0.88rem', cursor: 'pointer',
                        backgroundColor: activeTab === 'danger' ? '#B42318' : 'var(--paper-deep)',
                        color: activeTab === 'danger' ? '#ffffff' : 'var(--text-secondary)',
                        transition: 'all 0.2s ease'
                    }}
                >
                    <Warning fontSize="small" /> Danger Zone & Transfer
                </button>

                <div style={{ marginLeft: 'auto' }}>
                    <button
                        onClick={() => setPreviewOpen(true)}
                        style={{
                            display: 'flex', alignItems: 'center', gap: '6px',
                            padding: '10px 18px', borderRadius: '8px', border: '1px solid var(--primary)',
                            fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer',
                            backgroundColor: 'var(--bg-card)', color: 'var(--accent-text)',
                            transition: 'all 0.2s ease'
                        }}
                    >
                        <Visibility fontSize="small" /> Preview Student Page
                    </button>
                </div>
            </div>

            {/* Settings Container */}
            <div className="settings-container">
                
                {/* SHOWCASE BUILDER TAB */}
                {activeTab === 'showcase' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>

                        {/* Banner & Hero Branding */}
                        <div className="settings-section">
                            <h3><PhotoLibrary /> Club Hero & Cover Banner</h3>
                            <div className="settings-grid">
                                <div className="setting-item" style={{ gridColumn: '1 / -1' }}>
                                    <label>Cover Banner Image URL</label>
                                    <div className="setting-description">High quality banner image displayed at the top of your public student landing page</div>
                                    <input 
                                        type="text" 
                                        className="form-control"
                                        placeholder="https://images.unsplash.com/photo-..."
                                        value={tempShowcase.bannerUrl || ''}
                                        onChange={e => setTempShowcase({ ...tempShowcase, bannerUrl: e.target.value })}
                                    />
                                    {tempShowcase.bannerUrl && (
                                        <div style={{ marginTop: '12px', height: '140px', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-light)' }}>
                                            <img src={tempShowcase.bannerUrl} alt="Banner Preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                        </div>
                                    )}
                                </div>

                                <div className="setting-item" style={{ gridColumn: '1 / -1' }}>
                                    <label>Club Motto / Catchy Tagline</label>
                                    <div className="setting-description">A short, inspiring sentence that highlights your club's primary mission</div>
                                    <input 
                                        type="text" 
                                        className="form-control"
                                        placeholder="e.g. Empowering Student Developers & Innovators across Campus"
                                        value={tempShowcase.tagline || ''}
                                        onChange={e => setTempShowcase({ ...tempShowcase, tagline: e.target.value })}
                                    />
                                </div>

                                <div className="setting-item" style={{ gridColumn: '1 / -1' }}>
                                    <label>Detailed About & Mission Statement</label>
                                    <div className="setting-description">Full story, values, activities, and goals of your club for prospective student members</div>
                                    <textarea 
                                        className="form-control"
                                        rows={4}
                                        placeholder="Explain what your club does, weekly meetups, projects, and why students should join..."
                                        value={tempShowcase.aboutRichText || ''}
                                        onChange={e => setTempShowcase({ ...tempShowcase, aboutRichText: e.target.value })}
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Past Events Photo Gallery Builder */}
                        <div className="settings-section">
                            <h3><PhotoLibrary /> Past Events Photo Gallery</h3>
                            <div className="setting-description" style={{ marginBottom: '16px' }}>
                                Add photos and details of your past flagship events, workshops, hackathons, and celebrations so prospective students can explore your club's history.
                            </div>

                            {/* Add Event Photo Form */}
                            <div style={{ backgroundColor: 'var(--paper)', padding: '16px', borderRadius: '12px', border: '1px dashed var(--border-strong)', marginBottom: '20px' }}>
                                <h4 style={{ margin: '0 0 12px', fontSize: '0.92rem', color: 'var(--ink)', fontWeight: 600 }}>Add an event to the gallery</h4>

                                {pastEvents.length === 0 ? (
                                    <div style={{ padding: '12px', backgroundColor: 'var(--sun-soft)', borderRadius: '8px', border: '1px solid var(--border-light)', textAlign: 'center', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                                        Your club has not held any events yet. Once an event is over, you can add its photos here.
                                    </div>
                                ) : (
                                    <>
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '12px' }}>
                                            <div>
                                                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>Past event *</label>
                                                <select
                                                    className="form-control"
                                                    value={selectedEventId}
                                                    onChange={e => setSelectedEventId(e.target.value)}
                                                    style={{ height: '38px', padding: '0 10px' }}
                                                >
                                                    <option value="">-- Choose an event --</option>
                                                    {pastEvents.map(e => (
                                                        <option key={e.eventId} value={e.eventId}>
                                                            {e.name} ({e.startTime ? e.startTime.toDate().toLocaleDateString() : 'N/A'}){(tempShowcase.pastEventsGallery || []).some(g => g.id === e.eventId) ? ' - in gallery' : ''}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div>
                                                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                                                    Cover photo {(tempShowcase.pastEventsGallery || []).some(g => g.id === selectedEventId) ? '(optional, replaces current)' : '*'}
                                                </label>
                                                <input
                                                    id="galleryFileInput"
                                                    type="file"
                                                    accept="image/*"
                                                    className="form-control"
                                                    onChange={e => setGalleryFile(e.target.files?.[0] || null)}
                                                    style={{ height: '38px', padding: '4px 10px' }}
                                                />
                                            </div>
                                            <div>
                                                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>Event photos (choose several)</label>
                                                <input
                                                    id="galleryPhotosInput"
                                                    type="file"
                                                    accept="image/*"
                                                    multiple
                                                    className="form-control"
                                                    onChange={e => setGalleryPhotos(Array.from(e.target.files || []).slice(0, 30))}
                                                    style={{ height: '38px', padding: '4px 10px' }}
                                                />
                                                {galleryPhotos.length > 0 && <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 4 }}>{galleryPhotos.length} photo(s) selected</div>}
                                            </div>
                                        </div>
                                        <div style={{ marginBottom: '12px' }}>
                                            <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>Caption (optional)</label>
                                            <input
                                                type="text"
                                                className="form-control"
                                                placeholder="Short caption describing the event..."
                                                value={newGalleryDesc}
                                                onChange={e => setNewGalleryDesc(e.target.value)}
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            className="btn-custom primary"
                                            onClick={handleAddGalleryItem}
                                            style={{ fontSize: '0.82rem', padding: '8px 16px' }}
                                            disabled={uploadingGallery}
                                        >
                                            <Add fontSize="small" /> {uploadingGallery ? (galleryProgress || 'Uploading...') : 'Upload to gallery'}
                                        </button>
                                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 8 }}>Photos are saved right away and shown to all students on your club page. Pick the same event again to add more photos.</div>
                                    </>
                                )}
                            </div>

                            {/* Existing Gallery Grid */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '16px' }}>
                                {(tempShowcase.pastEventsGallery || []).map((item) => (
                                    <div key={item.id} style={{ border: '1px solid var(--border-light)', borderRadius: '12px', overflow: 'hidden', backgroundColor: 'var(--bg-card)', position: 'relative' }}>
                                        <img src={item.imageUrl} alt={item.title} style={{ width: '100%', height: '140px', objectFit: 'cover' }} />
                                        <div style={{ padding: '12px' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                                                <h5 style={{ margin: 0, fontWeight: 600, fontSize: '0.88rem', color: 'var(--ink)' }}>{item.title}</h5>
                                                {item.date && <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 600 }}>{item.date}</span>}
                                            </div>
                                            {item.description && <p style={{ margin: '6px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.3 }}>{item.description}</p>}
                                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 6, fontWeight: 600 }}>Cover + {(item.photos || []).length} photo(s)</div>
                                            {(item.photos || []).length > 0 && (
                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                                                    {(item.photos || []).map(url => (
                                                        <div key={url} style={{ position: 'relative', width: 56, height: 42 }}>
                                                            <img src={url} alt="" title="Click to make this the cover" onClick={() => handleMakeCover(item.id, url)} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 6, cursor: 'pointer' }} />
                                                            <button type="button" aria-label="Remove photo" onClick={() => handleRemoveGalleryPhoto(item.id, url)}
                                                                style={{ position: 'absolute', top: -6, right: -6, width: 18, height: 18, borderRadius: '50%', border: '1px solid var(--line-strong)', background: 'var(--bg-card)', color: 'var(--ink)', fontSize: 11, lineHeight: '14px', padding: 0, cursor: 'pointer' }}>×</button>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                            <input id={`gallery-add-${item.id}`} type="file" accept="image/*" multiple hidden
                                                onChange={(e) => { handleAddPhotosToItem(item.id, e.target.files); e.target.value = ''; }} />
                                            {cardBusy?.id === item.id ? (
                                                <div style={{ marginTop: 10, fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-text)' }}>{cardBusy.text}</div>
                                            ) : confirmDeleteId === item.id ? (
                                                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
                                                    <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--ink)' }}>Delete this event and all its photos?</span>
                                                    <button type="button" onClick={() => handleRemoveGalleryItem(item.id)}
                                                        style={{ backgroundColor: '#B42318', color: '#fff', border: 'none', borderRadius: '6px', padding: '4px 10px', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer' }}>
                                                        Yes, delete
                                                    </button>
                                                    <button type="button" onClick={() => setConfirmDeleteId(null)}
                                                        style={{ backgroundColor: 'var(--bg-secondary, #eee)', color: 'var(--ink)', border: '1px solid var(--border-light)', borderRadius: '6px', padding: '4px 10px', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer' }}>
                                                        Cancel
                                                    </button>
                                                </div>
                                            ) : (
                                                <div style={{ display: 'flex', gap: 8, marginTop: '10px' }}>
                                                    <button type="button" onClick={() => document.getElementById(`gallery-add-${item.id}`)?.click()}
                                                        style={{ backgroundColor: 'var(--indigo-soft)', color: 'var(--ink)', border: 'none', borderRadius: '6px', padding: '4px 10px', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer' }}>
                                                        Add photos
                                                    </button>
                                                    <button type="button" onClick={() => setConfirmDeleteId(item.id)}
                                                        style={{ backgroundColor: 'var(--coral-soft)', color: 'var(--ink)', border: 'none', borderRadius: '6px', padding: '4px 10px', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer' }}>
                                                        Delete
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Key Metrics & Highlights */}
                        <div className="settings-section">
                            <h3><StarBorder /> Key Club Highlights & Metrics</h3>
                            <div className="setting-description" style={{ marginBottom: '16px' }}>
                                Add impressive key statistics to showcase on your landing page (e.g. 500+ Members, 20+ Hackathons, 15 Awards).
                            </div>

                            <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap' }}>
                                <input 
                                    type="text" 
                                    className="form-control" 
                                    placeholder="Metric Value (e.g. 500+)" 
                                    value={newHighlightVal}
                                    onChange={e => setNewHighlightVal(e.target.value)}
                                    style={{ flex: '1', minWidth: '150px' }}
                                />
                                <input 
                                    type="text" 
                                    className="form-control" 
                                    placeholder="Metric Label (e.g. Active Members)" 
                                    value={newHighlightLabel}
                                    onChange={e => setNewHighlightLabel(e.target.value)}
                                    style={{ flex: '2', minWidth: '200px' }}
                                />
                                <button type="button" className="btn-custom primary" onClick={handleAddHighlight} style={{ padding: '8px 16px', fontSize: '0.82rem' }}>
                                    <Add fontSize="small" /> Add Metric
                                </button>
                            </div>

                            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                                {(tempShowcase.highlights || []).map((h) => (
                                    <div key={h.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', backgroundColor: 'var(--paper-deep)', padding: '10px 16px', borderRadius: '10px', border: '1px solid var(--border-strong)' }}>
                                        <div>
                                            <div style={{ fontWeight: 600, fontSize: '1rem', color: 'var(--accent-text)' }}>{h.value}</div>
                                            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{h.label}</div>
                                        </div>
                                        <button onClick={() => handleRemoveHighlight(h.id)} style={{ background: 'none', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', fontSize: '1.2rem', marginLeft: '6px' }}>&times;</button>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Why Join Us Benefits */}
                        <div className="settings-section">
                            <h3><HelpOutline /> "Why Join Us?" Member Benefits</h3>
                            <div style={{ display: 'flex', gap: '12px', marginBottom: '16px' }}>
                                <input 
                                    type="text" 
                                    className="form-control" 
                                    placeholder="e.g. Free technical bootcamps & mentorship" 
                                    value={newBenefitText}
                                    onChange={e => setNewBenefitText(e.target.value)}
                                />
                                <button type="button" className="btn-custom primary" onClick={handleAddBenefit} style={{ padding: '8px 16px', fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
                                    <Add fontSize="small" /> Add Benefit
                                </button>
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                {(tempShowcase.whyJoinUs || []).map((benefit, idx) => (
                                    <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#ecfdf5', padding: '10px 16px', borderRadius: '8px', border: '1px solid #a7f3d0' }}>
                                        <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#2F7A52' }}>✓ {benefit}</span>
                                        <button onClick={() => handleRemoveBenefit(idx)} style={{ background: 'none', border: 'none', color: '#2F7A52', cursor: 'pointer', fontWeight: 600 }}>&times;</button>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Social Links & Contact */}
                        <div className="settings-section">
                            <h3><Language /> Social Media & Contact Links</h3>
                            <div className="settings-grid">
                                <div className="setting-item">
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Instagram fontSize="small" /> Instagram URL</label>
                                    <input 
                                        type="text" className="form-control" placeholder="https://instagram.com/yourclub"
                                        value={tempShowcase.socialLinks?.instagram || ''}
                                        onChange={e => setTempShowcase({ ...tempShowcase, socialLinks: { ...tempShowcase.socialLinks, instagram: e.target.value } })}
                                    />
                                </div>
                                <div className="setting-item">
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><LinkedIn fontSize="small" /> LinkedIn URL</label>
                                    <input 
                                        type="text" className="form-control" placeholder="https://linkedin.com/company/yourclub"
                                        value={tempShowcase.socialLinks?.linkedin || ''}
                                        onChange={e => setTempShowcase({ ...tempShowcase, socialLinks: { ...tempShowcase.socialLinks, linkedin: e.target.value } })}
                                    />
                                </div>
                                <div className="setting-item">
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Language fontSize="small" /> Official Website</label>
                                    <input 
                                        type="text" className="form-control" placeholder="https://yourclub.edu"
                                        value={tempShowcase.socialLinks?.website || ''}
                                        onChange={e => setTempShowcase({ ...tempShowcase, socialLinks: { ...tempShowcase.socialLinks, website: e.target.value } })}
                                    />
                                </div>
                                <div className="setting-item">
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Email fontSize="small" /> Contact Email</label>
                                    <input 
                                        type="email" className="form-control" placeholder="club@university.edu"
                                        value={tempShowcase.socialLinks?.email || ''}
                                        onChange={e => setTempShowcase({ ...tempShowcase, socialLinks: { ...tempShowcase.socialLinks, email: e.target.value } })}
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Custom FAQs */}
                        <div className="settings-section">
                            <h3><HelpOutline /> Prospective Member FAQs</h3>
                            <div style={{ backgroundColor: 'var(--paper)', padding: '16px', borderRadius: '12px', border: '1px dashed var(--border-strong)', marginBottom: '16px' }}>
                                <div style={{ marginBottom: '10px' }}>
                                    <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>Question *</label>
                                    <input type="text" className="form-control" placeholder="e.g. Who can join this club?" value={newFaqQ} onChange={e => setNewFaqQ(e.target.value)} />
                                </div>
                                <div style={{ marginBottom: '10px' }}>
                                    <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>Answer *</label>
                                    <textarea className="form-control" rows={2} placeholder="Enter answer..." value={newFaqA} onChange={e => setNewFaqA(e.target.value)} />
                                </div>
                                <button type="button" className="btn-custom primary" onClick={handleAddFaq} style={{ padding: '8px 16px', fontSize: '0.82rem' }}>
                                    <Add fontSize="small" /> Add FAQ
                                </button>
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                {(tempShowcase.faqs || []).map((faq) => (
                                    <div key={faq.id} style={{ border: '1px solid var(--border-light)', padding: '12px 16px', borderRadius: '10px', backgroundColor: 'var(--bg-card)' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <h5 style={{ margin: 0, fontWeight: 600, fontSize: '0.88rem', color: 'var(--ink)' }}>Q: {faq.question}</h5>
                                            <button onClick={() => handleRemoveFaq(faq.id)} style={{ background: 'none', border: 'none', color: '#B42318', cursor: 'pointer', fontWeight: 600 }}>Delete</button>
                                        </div>
                                        <p style={{ margin: '6px 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>A: {faq.answer}</p>
                                    </div>
                                ))}
                            </div>
                        </div>

                    </div>
                )}

                {/* GENERAL SETTINGS TAB */}
                {activeTab === 'general' && (
                    <>
                <div className="settings-section">
                    <h3><Tune /> General Settings</h3>
                    <div className="settings-grid">
                        <div className="setting-item">
                            <label htmlFor="club-name">Club Name</label>
                            <input 
                                type="text" 
                                id="club-name" 
                                className="form-control" 
                                value={tempSettings.name}
                                onChange={e => setTempSettings({ ...tempSettings, name: e.target.value })}
                            />
                        </div>
                        <div className="setting-item">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <label htmlFor="club-description">Club Description</label>
                                <AIWriteButton
                                    feature="club-description"
                                    buildPrompt={() => `Write an engaging 3-4 sentence description for a university club called "${tempSettings.name}" (category: ${tempSettings.category}). ` +
                                        (tempSettings.description ? `Improve this draft, keeping its facts: "${tempSettings.description}". ` : '') +
                                        'Friendly, inclusive tone for students. Plain text only, no markdown, no emojis.'}
                                    onResult={(text) => setTempSettings({ ...tempSettings, description: text })}
                                />
                            </div>
                            <textarea 
                                id="club-description" 
                                className="form-control" 
                                rows={3}
                                value={tempSettings.description}
                                onChange={e => setTempSettings({ ...tempSettings, description: e.target.value })}
                            ></textarea>
                        </div>
                        <div className="setting-item">
                            <label htmlFor="club-category">Club Category</label>
                            <select 
                                id="club-category" 
                                className="form-control"
                                value={tempSettings.category}
                                onChange={e => setTempSettings({ ...tempSettings, category: e.target.value })}
                            >
                                <option value="Academic">Academic</option>
                                <option value="Technology">Technology</option>
                                <option value="Sports">Sports</option>
                                <option value="Arts">Arts</option>
                                <option value="Cultural">Cultural</option>
                            </select>
                        </div>
                        <div className="setting-item">
                            <label>Club Visibility</label>
                            <div className="setting-description">Control who can see your club page and events</div>
                            <select 
                                id="club-visibility" 
                                className="form-control"
                                value={tempSettings.visibility}
                                onChange={e => setTempSettings({ ...tempSettings, visibility: e.target.value })}
                            >
                                <option value="public">Public (Visible to everyone)</option>
                                <option value="university">University Only</option>
                                <option value="members">Members Only</option>
                            </select>
                        </div>
                    </div>
                </div>

                {/* Notification Settings */}
                <div className="settings-section">
                    <h3><Notifications /> Notification Settings</h3>
                    <div className="settings-grid">
                        <div className="setting-item">
                            <label>Email Notifications</label>
                            <div className="setting-description">Receive email notifications for club activities</div>
                            <label className="toggle-switch">
                                <input 
                                    type="checkbox" 
                                    checked={tempSettings.notifications.email}
                                    onChange={e => setTempSettings({
                                        ...tempSettings,
                                        notifications: { ...tempSettings.notifications, email: e.target.checked }
                                    })}
                                />
                                <span className="toggle-slider"></span>
                            </label>
                        </div>
                        <div className="setting-item">
                            <label>Push Notifications</label>
                            <div className="setting-description">Get push notifications on your device</div>
                            <label className="toggle-switch">
                                <input 
                                    type="checkbox" 
                                    checked={tempSettings.notifications.push}
                                    onChange={e => setTempSettings({
                                        ...tempSettings,
                                        notifications: { ...tempSettings.notifications, push: e.target.checked }
                                    })}
                                />
                                <span className="toggle-slider"></span>
                            </label>
                        </div>
                        <div className="setting-item">
                            <label>Event Reminders</label>
                            <div className="setting-description">Send reminders before events</div>
                            <label className="toggle-switch">
                                <input 
                                    type="checkbox" 
                                    checked={tempSettings.notifications.eventReminders}
                                    onChange={e => setTempSettings({
                                        ...tempSettings,
                                        notifications: { ...tempSettings.notifications, eventReminders: e.target.checked }
                                    })}
                                />
                                <span className="toggle-slider"></span>
                            </label>
                        </div>
                        <div className="setting-item">
                            <label>New Member Alerts</label>
                            <div className="setting-description">Notify when new members join</div>
                            <label className="toggle-switch">
                                <input 
                                    type="checkbox" 
                                    checked={tempSettings.notifications.newMembers}
                                    onChange={e => setTempSettings({
                                        ...tempSettings,
                                        notifications: { ...tempSettings.notifications, newMembers: e.target.checked }
                                    })}
                                />
                                <span className="toggle-slider"></span>
                            </label>
                        </div>
                    </div>
                </div>

                {/* Appearance Settings */}
                <div className="settings-section">
                    <h3><Palette /> Appearance</h3>
                    <div className="settings-grid">
                        <div className="setting-item">
                            <label>Club Logo</label>
                            <div className="setting-description">Upload your club logo (Recommended: 300x300px)</div>
                            <div className="avatar-upload">
                                <img src={tempSettings.logo} alt="Club Logo" className="avatar-preview" />
                                <div>
                                    <input 
                                        type="file" 
                                        id="logo-upload" 
                                        className="file-input" 
                                        accept="image/*"
                                        onChange={handleLogoUpload}
                                    />
                                    <label htmlFor="logo-upload" className="file-label">
                                        <Upload fontSize="small" /> Choose Image
                                    </label>
                                </div>
                            </div>
                        </div>
                        <div className="setting-item">
                            <label>Primary Color</label>
                            <div className="setting-description">Choose your club's primary color theme</div>
                            <div className="color-picker">
                                {[
                                    { hex: '#A3133F', name: 'Maroon' },
                                    { hex: '#B07A12', name: 'Gold' },
                                    { hex: '#A3133F', name: 'Blue' },
                                    { hex: '#4CAF50', name: 'Green' },
                                    { hex: '#2196F3', name: 'Light Blue' },
                                    { hex: '#9C27B0', name: 'Purple' },
                                    { hex: '#FF5722', name: 'Orange' }
                                ].map((color) => (
                                    <div 
                                        key={color.hex}
                                        className={`color-option ${tempSettings.primaryColor === color.hex ? 'selected' : ''}`}
                                        style={{ backgroundColor: color.hex }}
                                        onClick={() => handleColorSelect(color.hex)}
                                        title={color.name}
                                    />
                                ))}
                            </div>
                        </div>
                        <div className="setting-item">
                            <label>Dark Mode</label>
                            <div className="setting-description">Switch the whole site between light and dark (saved to your account)</div>
                            <label className="toggle-switch">
                                <input 
                                    type="checkbox" 
                                    checked={isDark}
                                    onChange={e => setDark(e.target.checked)}
                                />
                                <span className="toggle-slider"></span>
                            </label>
                        </div>
                    </div>
                </div>

                {/* Membership Settings */}
                <div className="settings-section">
                    <h3><People /> Membership Settings</h3>
                    <div className="settings-grid">
                        <div className="setting-item">
                            <label>Member Roles</label>
                            <div className="setting-description">Allow members to have different roles</div>
                            <label className="toggle-switch">
                                <input 
                                    type="checkbox" 
                                    checked={tempSettings.membership.rolesEnabled}
                                    onChange={e => setTempSettings({
                                        ...tempSettings,
                                        membership: { ...tempSettings.membership, rolesEnabled: e.target.checked }
                                    })}
                                />
                                <span className="toggle-slider"></span>
                            </label>
                        </div>
                        <div className="setting-item">
                            <label htmlFor="max-members">Maximum Members</label>
                            <div className="setting-description">Set a limit for club members (0 for unlimited)</div>
                            <input 
                                type="number" 
                                id="max-members" 
                                className="form-control" 
                                min={0}
                                value={tempSettings.membership.maxMembers}
                                onChange={e => setTempSettings({
                                    ...tempSettings,
                                    membership: { ...tempSettings.membership, maxMembers: parseInt(e.target.value) || 0 }
                                })}
                            />
                        </div>
                    </div>
                </div>

                {/* Event Settings */}
                <div className="settings-section">
                    <h3><EventAvailable /> Event Settings</h3>
                    <div className="settings-grid">
                        <div className="setting-item">
                            <label htmlFor="event-creation">Event Creation</label>
                            <div className="setting-description">Who can create events for the club</div>
                            <select 
                                id="event-creation" 
                                className="form-control"
                                value={tempSettings.events.creationLevel}
                                onChange={e => setTempSettings({
                                    ...tempSettings,
                                    events: { ...tempSettings.events, creationLevel: e.target.value }
                                })}
                            >
                                <option value="executives">Executives Only</option>
                                <option value="officers">Officers and Above</option>
                                <option value="members">All Members</option>
                            </select>
                        </div>
                        <div className="setting-item">
                            <label>RSVP Required</label>
                            <div className="setting-description">Require RSVP for all events</div>
                            <label className="toggle-switch">
                                <input 
                                    type="checkbox" 
                                    checked={tempSettings.events.rsvpRequired}
                                    onChange={e => setTempSettings({
                                        ...tempSettings,
                                        events: { ...tempSettings.events, rsvpRequired: e.target.checked }
                                    })}
                                />
                                <span className="toggle-slider"></span>
                            </label>
                        </div>
                        <div className="setting-item">
                            <label htmlFor="event-visibility">Default Event Visibility</label>
                            <div className="setting-description">Default visibility setting for new events</div>
                            <select 
                                id="event-visibility" 
                                className="form-control"
                                value={tempSettings.events.defaultVisibility}
                                onChange={e => setTempSettings({
                                    ...tempSettings,
                                    events: { ...tempSettings.events, defaultVisibility: e.target.value }
                                })}
                            >
                                <option value="public">Public</option>
                                <option value="university">University Only</option>
                                <option value="members">Members Only</option>
                            </select>
                        </div>
                        <div className="setting-item">
                            <label>Event Capacity Warning</label>
                            <div className="setting-description">Show warning when event reaches capacity</div>
                            <label className="toggle-switch">
                                <input 
                                    type="checkbox" 
                                    checked={tempSettings.events.capacityWarning}
                                    onChange={e => setTempSettings({
                                        ...tempSettings,
                                        events: { ...tempSettings.events, capacityWarning: e.target.checked }
                                    })}
                                />
                                <span className="toggle-slider"></span>
                            </label>
                        </div>
                    </div>
                </div>
                </>
                )}

                {/* Danger Zone Tab */}
                {activeTab === 'danger' && (
                <div className="settings-section danger-zone">
                    <h3><Warning /> Danger Zone</h3>
                    <div className="settings-grid">
                        <div className="setting-item">
                            <label>Transfer Club Ownership</label>
                            <div className="setting-description">Transfer presidency to another member. This action is irreversible.</div>
                            <button
                                className="btn-custom danger" 
                                onClick={() => setTransferModalOpen(true)}
                                onMouseEnter={() => setShowWarningText(true)}
                                onMouseLeave={() => setShowWarningText(false)}
                            >
                                <People fontSize="small" /> Transfer Ownership
                            </button>
                            {showWarningText && (
                                <div className="warning-text">
                                    <Warning fontSize="inherit" /> You will lose administrative privileges after transfer.
                                </div>
                            )}
                        </div>
                        
                        <div className="setting-item">
                            <label>Delete Club</label>
                            <div className="setting-description">Permanently delete this club and all its data. This cannot be undone!</div>
                            {!showConfirmationSteps ? (
                                <button className="btn-custom danger" onClick={() => setShowConfirmationSteps(true)}>
                                    <Delete fontSize="small" /> Delete Club
                                </button>
                            ) : (
                                <div className="confirmation-steps">
                                    <p>
                                        <Warning fontSize="inherit" /> Are you absolutely sure? This will permanently delete all club data.
                                    </p>
                                    <div style={{ display: 'flex', gap: '8px' }}>
                                        <button
                                            className="btn-custom danger-outline btn-sm"
                                            onClick={() => {
                                                setShowConfirmationSteps(false);
                                                setDeleteModalOpen(true);
                                            }}
                                        >
                                            I understand, proceed
                                        </button>
                                        <button className="btn-custom secondary btn-sm" onClick={() => setShowConfirmationSteps(false)}>
                                            Cancel
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
                )}

            </div>

            {/* Live Student Page Preview Modal */}
            <Modal open={previewOpen} onClose={() => setPreviewOpen(false)}>
                <Box sx={{
                    position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
                    width: '92%', maxWidth: 960, maxHeight: '90vh', overflowY: 'auto',
                    bgcolor: 'var(--bg-card)', borderRadius: '16px', boxShadow: '0 24px 48px rgba(0,0,0,0.2)', p: 0
                }}>
                    {/* Header */}
                    <Box sx={{ p: 2, px: 3, borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', bgcolor: 'var(--paper)' }}>
                        <Typography variant="h6" sx={{ fontWeight: 600, color: 'var(--accent-text)', display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Visibility fontSize="small" /> Student View Live Preview
                        </Typography>
                        <IconButton onClick={() => setPreviewOpen(false)}><Close /></IconButton>
                    </Box>

                    {/* Preview Body */}
                    <Box sx={{ p: 3 }}>
                        {/* Cover Banner */}
                        <Box sx={{
                            height: 200, borderRadius: '14px', overflow: 'hidden', position: 'relative',
                            background: tempShowcase.bannerUrl ? `url(${tempShowcase.bannerUrl}) center/cover` : 'linear-gradient(135deg, #A3133F 0%, #A3133F 100%)',
                            display: 'flex', alignItems: 'flex-end', p: 3, color: '#fff'
                        }}>
                            <Box sx={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgba(0,0,0,0.8), transparent)' }} />
                            <Box sx={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: 2 }}>
                                <img src={tempSettings.logo} alt="Logo" style={{ width: 64, height: 64, borderRadius: '50%', border: '3px solid #fff', objectFit: 'cover' }} />
                                <Box>
                                    <Typography variant="h5" sx={{ fontWeight: 600, textShadow: '0 2px 4px rgba(0,0,0,0.4)' }}>
                                        {tempSettings.name}
                                    </Typography>
                                    <Typography variant="body2" sx={{ opacity: 0.9, fontStyle: 'italic' }}>
                                        "{tempShowcase.tagline || 'Club Motto'}"
                                    </Typography>
                                </Box>
                            </Box>
                        </Box>

                        {/* Highlights Grid */}
                        {tempShowcase.highlights && tempShowcase.highlights.length > 0 && (
                            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 2, my: 3 }}>
                                {tempShowcase.highlights.map(h => (
                                    <Box key={h.id} sx={{ p: 2, bgcolor: 'var(--paper)', borderRadius: '12px', textAlign: 'center', border: '1px solid var(--border-light)' }}>
                                        <Typography variant="h4" sx={{ fontWeight: 600, color: 'var(--accent-text)' }}>{h.value}</Typography>
                                        <Typography variant="caption" sx={{ color: 'var(--text-muted)', fontWeight: 600 }}>{h.label}</Typography>
                                    </Box>
                                ))}
                            </Box>
                        )}

                        {/* About */}
                        <Box sx={{ mb: 3 }}>
                            <Typography variant="subtitle1" sx={{ fontWeight: 600, color: 'var(--ink)', mb: 1 }}>About the Club</Typography>
                            <Typography variant="body2" sx={{ color: 'var(--text-secondary)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                                {tempShowcase.aboutRichText}
                            </Typography>
                        </Box>

                        {/* Past Events Gallery */}
                        {tempShowcase.pastEventsGallery && tempShowcase.pastEventsGallery.length > 0 && (
                            <Box sx={{ mb: 3 }}>
                                <Typography variant="subtitle1" sx={{ fontWeight: 600, color: 'var(--ink)', mb: 1.5 }}>Past Events Photo Gallery</Typography>
                                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 2 }}>
                                    {tempShowcase.pastEventsGallery.map(img => (
                                        <Box key={img.id} sx={{ borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-light)' }}>
                                            <img src={img.imageUrl} alt={img.title} style={{ width: '100%', height: 130, objectFit: 'cover' }} />
                                            <Box sx={{ p: 1.2 }}>
                                                <Typography variant="subtitle2" sx={{ fontWeight: 600, fontSize: '0.82rem' }}>{img.title}</Typography>
                                                {img.description && <Typography variant="caption" sx={{ color: 'var(--text-muted)' }}>{img.description}</Typography>}
                                            </Box>
                                        </Box>
                                    ))}
                                </Box>
                            </Box>
                        )}
                    </Box>
                </Box>
            </Modal>

            {/* Transfer Ownership Modal */}
            {transferModalOpen && (
                <div className="modal-overlay" onClick={() => setTransferModalOpen(false)}>
                    <div className="modal-content-box" onClick={e => e.stopPropagation()}>
                        <div className="modal-header-box danger">
                            <h3>Transfer Club Ownership</h3>
                            <button className="modal-close-btn" onClick={() => setTransferModalOpen(false)}>&times;</button>
                        </div>
                        <div className="modal-body-box">
                            <div className="setting-item" style={{ marginBottom: '15px' }}>
                                <label htmlFor="new-president">Select New President</label>
                                <select 
                                    id="new-president" 
                                    className="form-control"
                                    value={newPresident}
                                    onChange={e => setNewPresident(e.target.value)}
                                >
                                    <option value="">Select a member</option>
                                    {clubMembers
                                        .filter(m => m.userId !== user?.userId)
                                        .map(m => (
                                            <option key={m.userId} value={m.userId}>
                                                {m.profile?.firstName} {m.profile?.lastName} ({m.email})
                                            </option>
                                        ))
                                    }
                                </select>
                            </div>
                            <div className="setting-item" style={{ marginBottom: '20px' }}>
                                <label htmlFor="transfer-message">Message to New President (Optional)</label>
                                <textarea 
                                    id="transfer-message" 
                                    className="form-control" 
                                    placeholder="I'm transferring club ownership to you..."
                                    value={transferMessage}
                                    onChange={e => setTransferMessage(e.target.value)}
                                ></textarea>
                            </div>
                            <div className="danger-alert-box">
                                <h4><Warning fontSize="small" /> Important Notice</h4>
                                <p>After transferring ownership, you will become a regular member and lose all administrative privileges. This action cannot be undone.</p>
                            </div>
                            <button className="btn-custom danger" onClick={handleTransferOwnership} style={{ width: '100%' }}>
                                <People fontSize="small" /> Confirm Transfer
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Delete Confirmation Modal */}
            {deleteModalOpen && (
                <div className="modal-overlay" onClick={() => setDeleteModalOpen(false)}>
                    <div className="modal-content-box" onClick={e => e.stopPropagation()}>
                        <div className="modal-header-box danger">
                            <h3>Confirm Club Deletion</h3>
                            <button className="modal-close-btn" onClick={() => setDeleteModalOpen(false)}>&times;</button>
                        </div>
                        <div className="modal-body-box">
                            <div className="danger-alert-box">
                                <h4><Warning fontSize="small" /> Permanent Action</h4>
                                <p>Deleting the club will permanently remove all data including events, members, and content. This cannot be recovered.</p>
                            </div>
                            <div className="setting-item" style={{ marginBottom: '15px' }}>
                                <label htmlFor="confirm-delete">To confirm, type the club name exactly as shown:</label>
                                <p style={{ fontWeight: 600, margin: '5px 0 10px', fontSize: '0.95rem' }}>"{settings.name}"</p>
                                <input 
                                    type="text" 
                                    id="confirm-delete" 
                                    className={`form-control ${shakeInput ? 'shake-input' : ''}`}
                                    placeholder="Type the club name here"
                                    value={confirmDeleteText}
                                    onChange={e => setConfirmDeleteText(e.target.value)}
                                />
                            </div>
                            <div className="setting-item" style={{ marginBottom: '20px' }}>
                                <label htmlFor="delete-reason">Reason for deletion (optional):</label>
                                <select 
                                    id="delete-reason" 
                                    className="form-control"
                                    value={deleteReason}
                                    onChange={e => setDeleteReason(e.target.value)}
                                >
                                    <option value="">Select a reason</option>
                                    <option value="club-closed">Club is no longer active</option>
                                    <option value="duplicate">Duplicate club</option>
                                    <option value="other">Other reason</option>
                                </select>
                            </div>
                            <button
                                className="btn-custom danger" 
                                onClick={handleDeleteClub} 
                                disabled={confirmDeleteText !== settings.name}
                                style={{ width: '100%' }}
                            >
                                <Delete fontSize="small" /> Permanently Delete Club
                            </button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
};
