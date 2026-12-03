import type { LanguageCode } from '../types/dars';

export interface TranslationDictionary {
  appName: string;
  dashboard: string;
  dailyReports: string;
  bitSubscriptions: string;
  bitChanges: string;
  agentsZones: string;
  reporting: string;
  excelSync: string;
  usersRoles: string;
  auditLogs: string;
  dataManagement: string;
  settings: string;
  signOut: string;
  online: string;
  offline: string;
  syncing: string;
}

export const TRANSLATIONS: Record<LanguageCode, TranslationDictionary> = {
  en: {
    appName: 'DARS 2.0',
    dashboard: 'Dashboard',
    dailyReports: 'Daily Reports',
    bitSubscriptions: 'Bit Subscriptions',
    bitChanges: 'Bit Changes',
    agentsZones: 'Agents & Zones',
    reporting: 'Reports & Analytics',
    excelSync: 'Excel Sync',
    usersRoles: 'Users & Roles',
    auditLogs: 'Audit Logs',
    dataManagement: 'Data & Backups',
    settings: 'Settings',
    signOut: 'Sign Out',
    online: 'Online',
    offline: 'Offline',
    syncing: 'Syncing',
  },
  fr: {
    appName: 'DARS 2.0',
    dashboard: 'Tableau de bord',
    dailyReports: 'Rapports journaliers',
    bitSubscriptions: 'Souscriptions Bit',
    bitChanges: 'Modifications Bit',
    agentsZones: 'Agents et Zones',
    reporting: 'Rapports et Analyses',
    excelSync: 'Synchronisation Excel',
    usersRoles: 'Utilisateurs et Rôles',
    auditLogs: "Journal d'audit",
    dataManagement: 'Données et Sauvegardes',
    settings: 'Paramètres',
    signOut: 'Déconnexion',
    online: 'En ligne',
    offline: 'Hors ligne',
    syncing: 'Synchronisation',
  },
  tw: {
    appName: 'DARS 2.0',
    dashboard: 'Nkonta Pon',
    dailyReports: 'Da Biara Amanneɛ',
    bitSubscriptions: 'Bit Nhyehyɛe',
    bitChanges: 'Bit Nsakrae',
    agentsZones: 'Adwumayɛfo ne Mpɔtam',
    reporting: 'Amanneɛ ne Nhwehwɛmu',
    excelSync: 'Excel Nkabom',
    usersRoles: 'Adwumayɛfo ne Tumi',
    auditLogs: 'Nhwehwɛmu Kyerɛwtohɔ',
    dataManagement: 'Nsɛm Sie ne Siesie',
    settings: 'Nhyehyɛe',
    signOut: 'Pue',
    online: 'Wɔ Intanɛt So',
    offline: 'Nni Intanɛt So',
    syncing: 'Rekabom',
  },
};
