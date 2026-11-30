import { useEffect, useState } from 'react';
import { clubRepository } from '../repositories/clubRepository';
import { User, UserRole } from '../types';
import { ROLE_LABELS, clubRoleOf } from '../utils/clubPermissions';

/** "Vice President · Robotics Club" for club officers; null for students and admins. One query per sign-in. */
export function useClubDesignation(user: User | null | undefined): { label: string | null; role: string | null } {
  const [label, setLabel] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!user || user.role !== UserRole.CLUB_OFFICER) { setLabel(null); setRole(null); return; }
    clubRepository.getClubsByOfficer(user.userId)
      .then((clubs) => {
        if (cancelled) return;
        const club = clubs[0];
        const r = clubRoleOf(club, user.userId);
        setRole(r);
        setLabel(club ? `${ROLE_LABELS[r || ''] || 'Officer'} · ${club.name}` : null);
      })
      .catch(() => { if (!cancelled) setLabel(null); });
    return () => { cancelled = true; };
  }, [user?.userId, user?.role]);
  return { label, role };
}
