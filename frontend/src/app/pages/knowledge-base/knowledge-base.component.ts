import { Component, OnInit, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { KnowledgeBaseService, KbAudience } from '../../services/knowledge-base.service';
import { NotificationService, Notification } from '../../services/notification.service';
import { AuthService } from '../../services/auth.service';
import { ThemeService } from '../../services/theme.service';
import { environment } from '../../../environments/environment';

type AudienceTab = 'student' | 'professor';
type SubTab = 'docs' | 'notifs';

@Component({
  selector: 'app-knowledge-base',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './knowledge-base.component.html',
  styleUrl: './knowledge-base.component.css'
})
export class KnowledgeBaseComponent implements OnInit {

  @ViewChild('fileInput') fileInput!: ElementRef<HTMLInputElement>;

  // ── Tabs ───────────────────────────────────
  audienceTab: AudienceTab = 'student';
  subTab: SubTab = 'docs';

  // ── State docs ─────────────────────────────
  studentDocs: any[] = [];
  profDocs:    any[] = [];
  status: any  = null;
  isDragOver   = false;
  filterType   = 'ALL';

  // ── State notifications ────────────────────
  notifications: Notification[] = [];
  newNotif: Partial<Notification> = {
    title: '', content: '', target: 'STUDENT',
    targetIds: 'ALL', priority: 'INFO', active: true
  };
  // Filières chargées depuis l'API
  filieres: string[] = [];
  selectedFilieres: string[] = [];
  allFilieres = true;
  // Professeurs chargés depuis l'API
  availableProfessors: {id: number, firstName: string, lastName: string, email: string, department: string}[] = [];
  selectedProfIds: number[] = [];
  allProfessors = true;
  showNotifForm = false;

  // ── Loading flags ──────────────────────────
  isLoadingDocs  = false;
  isUploading    = false;
  isReindexing   = false;
  isSavingNotif  = false;

  // ── Messages ───────────────────────────────
  successMsg = '';
  errorMsg   = '';

  // ── Edition TXT ───────────────────────────
  editingDoc:    any     = null;
  editContent:   string  = '';
  isLoadingEdit: boolean = false;
  isSavingEdit:  boolean = false;

  get dark(): boolean { return this.themeService.isDark; }
  toggleTheme() { this.themeService.toggleTheme(); }

  get currentAudience(): KbAudience {
    return this.audienceTab === 'student' ? 'student' : 'professor';
  }

  get currentDocs(): any[] {
    const docs = this.audienceTab === 'student' ? this.studentDocs : this.profDocs;
    if (this.filterType === 'ALL') return docs;
    return docs.filter(d => d.type === this.filterType);
  }

  get studentNotifs(): Notification[] {
    return this.notifications.filter(n => n.target === 'STUDENT');
  }
  get profNotifs(): Notification[] {
    return this.notifications.filter(n => n.target === 'PROFESSOR');
  }
  get currentNotifs(): Notification[] {
    return this.audienceTab === 'student' ? this.studentNotifs : this.profNotifs;
  }

  constructor(
    private kbService:   KnowledgeBaseService,
    private notifSvc:    NotificationService,
    private authService: AuthService,
    private themeService: ThemeService,
    private router:      Router,
    private http:        HttpClient
  ) {}

  ngOnInit() {
    if (this.authService.getRole() !== 'ADMIN') {
      this.router.navigate(['/login']); return;
    }
    this.loadStatus();
    this.loadDocs('student');
    this.loadDocs('professor');
    this.loadNotifications();
    this.loadFilieres();
    this.loadProfessors();
  }

  // ── Navigation tabs ────────────────────────
  setAudienceTab(tab: AudienceTab) {
    this.audienceTab = tab;
    this.filterType  = 'ALL';
    this.newNotif.target = tab === 'student' ? 'STUDENT' : 'PROFESSOR';
  }

  setSubTab(sub: SubTab) { this.subTab = sub; }

  // ── Chargement ────────────────────────────
  loadStatus() {
    this.kbService.getStatus().subscribe({
      next: s => this.status = s,
      error: () => this.status = null
    });
  }

  loadDocs(audience: KbAudience) {
    this.isLoadingDocs = true;
    this.kbService.listDocuments(audience).subscribe({
      next: res => {
        if (audience === 'student') this.studentDocs = res.documents || [];
        else                        this.profDocs    = res.documents || [];
        this.isLoadingDocs = false;
      },
      error: () => {
        this.showError('Impossible de charger les documents.');
        this.isLoadingDocs = false;
      }
    });
  }

  loadNotifications() {
    this.notifSvc.getAll().subscribe({
      next: list => this.notifications = list,
      error: ()  => {}
    });
  }

  loadFilieres() {
    this.http.get<string[]>(`${environment.apiBaseUrl}/api/student/filieres`).subscribe({
      next: list => this.filieres = list,
      error: () => {}
    });
  }

  loadProfessors() {
    this.http.get<any[]>(`${environment.apiBaseUrl}/api/student/professors`).subscribe({
      next: list => this.availableProfessors = list,
      error: () => {}
    });
  }

  // ── Upload ────────────────────────────────
  triggerUpload() { this.fileInput.nativeElement.click(); }

  onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) { this.uploadFile(input.files[0]); input.value = ''; }
  }

  onDrop(event: DragEvent) {
    event.preventDefault(); this.isDragOver = false;
    const file = event.dataTransfer?.files?.[0];
    if (file) this.uploadFile(file);
  }
  onDragOver(e: DragEvent) { e.preventDefault(); this.isDragOver = true; }
  onDragLeave() { this.isDragOver = false; }

  uploadFile(file: File) {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['pdf', 'docx', 'txt'].includes(ext)) {
      this.showError('Format non supporté. Utilisez PDF, DOCX ou TXT.'); return;
    }
    this.isUploading = true;
    this.kbService.uploadDocument(file, this.currentAudience).subscribe({
      next: res => {
        this.isUploading = false;
        this.showSuccess(res.message || `"${file.name}" indexé avec succès !`);
        this.loadDocs(this.currentAudience);
        this.loadStatus();
      },
      error: () => {
        this.isUploading = false;
        this.showError("Erreur lors de l'upload. Vérifiez que le service NLP est démarré.");
      }
    });
  }

  // ── Suppression ───────────────────────────
  deleteDoc(doc: any) {
    if (!confirm(`Supprimer "${doc.name}" de la base ${this.audienceTab} ?`)) return;
    this.kbService.deleteDocument(doc.name, this.currentAudience).subscribe({
      next: () => {
        this.showSuccess(`"${doc.name}" supprimé et base réindexée.`);
        this.loadDocs(this.currentAudience);
        this.loadStatus();
      },
      error: () => this.showError('Erreur lors de la suppression.')
    });
  }

  // ── Réindexation ─────────────────────────
  reindexAll() {
    if (!confirm('Réindexer toute la base de connaissances ?')) return;
    this.isReindexing = true;
    this.kbService.reindex('all').subscribe({
      next: res => {
        this.isReindexing = false;
        this.showSuccess(res.message || 'Base réindexée avec succès !');
        this.loadStatus();
      },
      error: () => { this.isReindexing = false; this.showError('Erreur réindexation.'); }
    });
  }

  // ── Edition TXT ───────────────────────────
  openEdit(doc: any) {
    this.editingDoc = doc; this.editContent = ''; this.isLoadingEdit = true;
    this.kbService.getContent(doc.name, this.currentAudience).subscribe({
      next: res => { this.editContent = res.content || ''; this.isLoadingEdit = false; },
      error: () => {
        this.isLoadingEdit = false;
        this.showError('Impossible de lire le contenu. Vérifiez que le service NLP est démarré.');
      }
    });
  }

  saveEdit() {
    if (!this.editingDoc) return;
    this.isSavingEdit = true;
    this.kbService.updateContent(this.editingDoc.name, this.editContent, this.currentAudience).subscribe({
      next: () => {
        this.isSavingEdit = false;
        this.showSuccess(`"${this.editingDoc.name}" mis à jour et réindexé.`);
        this.editingDoc = null;
        this.loadDocs(this.currentAudience);
      },
      error: () => { this.isSavingEdit = false; this.showError('Erreur lors de la sauvegarde.'); }
    });
  }

  cancelEdit() { this.editingDoc = null; this.editContent = ''; }

  // ── Notifications ────────────────────────
  toggleNotifForm() {
    this.showNotifForm = !this.showNotifForm;
    if (this.showNotifForm) {
      this.newNotif = {
        title: '', content: '',
        target: this.audienceTab === 'student' ? 'STUDENT' : 'PROFESSOR',
        targetIds: 'ALL', priority: 'INFO', active: true
      };
      this.selectedFilieres = [];
      this.allFilieres = true;
      this.selectedProfIds = [];
      this.allProfessors = true;
    }
  }

  // ── Professor targeting ────────────────────
  toggleProf(id: number) {
    const idx = this.selectedProfIds.indexOf(id);
    if (idx === -1) this.selectedProfIds.push(id);
    else            this.selectedProfIds.splice(idx, 1);
    this.allProfessors = this.selectedProfIds.length === 0;
  }

  isProfSelected(id: number) { return this.selectedProfIds.includes(id); }

  toggleAllProfs() {
    this.allProfessors = true;
    this.selectedProfIds = [];
    this.newNotif.targetIds = 'ALL';
  }

  toggleFiliere(f: string) {
    const idx = this.selectedFilieres.indexOf(f);
    if (idx === -1) this.selectedFilieres.push(f);
    else            this.selectedFilieres.splice(idx, 1);
    this.allFilieres = this.selectedFilieres.length === 0;
  }

  isFiliereSelected(f: string) { return this.selectedFilieres.includes(f); }

  toggleAllFilieres() {
    this.allFilieres = true;
    this.selectedFilieres = [];
    this.newNotif.targetIds = 'ALL';
  }

  saveNotif() {
    if (!this.newNotif.title?.trim() || !this.newNotif.content?.trim()) {
      this.showError('Titre et contenu sont obligatoires.'); return;
    }
    if (this.audienceTab === 'student') {
      this.newNotif.targetIds = this.allFilieres || this.selectedFilieres.length === 0
        ? 'ALL' : this.selectedFilieres.join(',');
    } else {
      this.newNotif.targetIds = this.allProfessors || this.selectedProfIds.length === 0
        ? 'ALL' : this.selectedProfIds.join(',');
    }
    this.isSavingNotif = true;
    this.notifSvc.create(this.newNotif).subscribe({
      next: () => {
        this.isSavingNotif = false;
        this.showNotifForm = false;
        this.showSuccess('Notification envoyée avec succès !');
        this.loadNotifications();
      },
      error: () => { this.isSavingNotif = false; this.showError('Erreur envoi notification.'); }
    });
  }

  toggleNotif(notif: Notification) {
    this.notifSvc.toggle(notif.id!).subscribe({
      next: () => this.loadNotifications(),
      error: () => this.showError('Erreur.')
    });
  }

  deleteNotif(notif: Notification) {
    if (!confirm(`Supprimer la notification "${notif.title}" ?`)) return;
    this.notifSvc.delete(notif.id!).subscribe({
      next: () => { this.showSuccess('Notification supprimée.'); this.loadNotifications(); },
      error: () => this.showError('Erreur suppression.')
    });
  }

  priorityLabel(p: string) {
    return p === 'URGENT' ? '🔴 Urgent' : p === 'WARNING' ? '🟡 Important' : '🔵 Info';
  }
  priorityClass(p: string) {
    return p === 'URGENT' ? 'prio-urgent' : p === 'WARNING' ? 'prio-warning' : 'prio-info';
  }
  targetLabel(n: Notification) {
    if (n.targetIds === 'ALL') return n.target === 'STUDENT' ? 'Tous les étudiants' : 'Tous les professeurs';
    return n.targetIds;
  }

  // ── Helpers docs ─────────────────────────
  formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} o`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
  }
  typeIcon(type: string) { return type==='PDF'?'📄':type==='DOCX'?'📝':'📃'; }
  typeBadgeClass(type: string) { return type==='PDF'?'badge-pdf':type==='DOCX'?'badge-docx':'badge-txt'; }

  private showSuccess(msg: string) {
    this.successMsg = msg; this.errorMsg = '';
    setTimeout(() => this.successMsg = '', 5000);
  }
  private showError(msg: string) {
    this.errorMsg = msg; this.successMsg = '';
    setTimeout(() => this.errorMsg = '', 7000);
  }

  goBack() { this.router.navigate(['/admin']); }
}
