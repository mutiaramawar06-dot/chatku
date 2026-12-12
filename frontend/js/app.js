/**
 * Main Application Orchestrator (Pure Vanilla JS ES Modules)
 */

import { ApiClient, resolveImageUrl } from './api.js';
import { AuthService } from './auth.js';
import { ContactsService } from './contacts.js';
import { ChatService, buildAvatarPlaceholderSvg } from './chat.js';
import { FcmService } from './fcm.js';
import { observeLazyImages } from './lazy.js';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

class App {
    constructor() {
        this.currentUser = null;
        this.activePartner = null;
        this.cachedConversations = [];
        this.cachedContacts = [];
        this.lastMessageSignature = '';
        this.previousUnreadByUser = {};
        this.hasInitializedUnread = false;
        this.pendingChatUserId = new URLSearchParams(window.location.search).get('chat') || null;

        this.initDom();
        this.initTheme();
        this.bindEvents();
        this.checkAuth();
        this.initPwa();
    }

    initDom() {
        // Screens
        this.authScreen = document.getElementById('auth-screen');
        this.mainScreen = document.getElementById('main-screen');

        // Theme toggles
        this.themeToggleBtns = [
            document.getElementById('auth-theme-toggle'),
            document.getElementById('theme-toggle-btn'),
        ].filter(Boolean);

        // Auth Tabs & Forms
        this.tabLoginBtn = document.getElementById('tab-login-btn');
        this.tabRegisterBtn = document.getElementById('tab-register-btn');
        this.loginForm = document.getElementById('login-form');
        this.registerForm = document.getElementById('register-form');
        this.authAlert = document.getElementById('auth-alert');
        this.regPhotoInput = document.getElementById('reg-photo');
        this.regPhotoPreviewWrap = document.getElementById('reg-photo-preview-wrap');
        this.regPhotoPreview = document.getElementById('reg-photo-preview');
        this.regPhotoName = document.getElementById('reg-photo-name');

        // App Sidebar Tabs & Search
        this.tabChatsBtn = document.getElementById('nav-chats-btn');
        this.tabContactsBtn = document.getElementById('nav-contacts-btn');
        this.tabProfileBtn = document.getElementById('nav-profile-btn');
        this.totalUnreadBadge = document.getElementById('total-unread-badge');
        this.panelChats = document.getElementById('panel-chats');
        this.panelContacts = document.getElementById('panel-contacts');
        this.panelProfile = document.getElementById('panel-profile');
        this.chatSearchInput = document.getElementById('chat-search-input');
        this.contactSearchInput = document.getElementById('contact-search-input');

        // Containers
        this.conversationsList = document.getElementById('conversations-list');
        this.contactsList = document.getElementById('contacts-list');
        this.messagesContainer = document.getElementById('messages-container');

        // Chat Header & Input
        this.chatArea = document.getElementById('chat-area');
        this.emptyChatPlaceholder = document.getElementById('empty-chat-placeholder');
        this.emptyGotoContactsBtn = document.getElementById('empty-goto-contacts-btn');
        this.activeChatView = document.getElementById('active-chat-view');
        this.chatPartnerName = document.getElementById('chat-partner-name');
        this.chatPartnerPhone = document.getElementById('chat-partner-phone');
        this.chatPartnerAvatar = document.getElementById('chat-partner-avatar');
        this.chatForm = document.getElementById('chat-form');
        this.messageInput = document.getElementById('message-input');
        this.sendMessageBtn = document.getElementById('send-message-btn');
        this.imageInput = document.getElementById('image-input');
        this.imagePreviewBox = document.getElementById('image-preview-box');
        this.imagePreviewImg = document.getElementById('image-preview-img');
        this.imagePreviewName = document.getElementById('image-preview-name');
        this.imagePreviewSize = document.getElementById('image-preview-size');
        this.removeImageBtn = document.getElementById('remove-image-btn');
        this.chatBackBtn = document.getElementById('chat-back-btn');
        this.switchTabBtn = document.getElementById('switch-tab-btn');
        this.userActiveLabel = document.getElementById('user-active-label');
        this.switchAccountHeaderBtn = document.getElementById('switch-account-header-btn');

        // Modals
        this.contactModal = document.getElementById('contact-modal');
        this.contactModalTitle = document.getElementById('contact-modal-title');
        this.contactForm = document.getElementById('contact-form');
        this.contactModalId = document.getElementById('contact-modal-id');
        this.contactModalPhone = document.getElementById('contact-modal-phone');
        this.contactModalAlias = document.getElementById('contact-modal-alias');
        this.contactModalAlert = document.getElementById('contact-modal-alert');
        this.closeContactModalBtn = document.getElementById('close-contact-modal-btn');
        this.cancelContactModalBtn = document.getElementById('cancel-contact-modal-btn');
        this.openAddContactBtn = document.getElementById('open-add-contact-btn');

        // Image Lightbox
        this.imageLightbox = document.getElementById('image-lightbox');
        this.lightboxImg = document.getElementById('lightbox-img');
        this.lightboxOpenNew = document.getElementById('lightbox-open-new');
        this.closeLightboxBtn = document.getElementById('close-lightbox-btn');

        // Profile Panel Items
        this.profileAvatar = document.getElementById('profile-avatar');
        this.profileName = document.getElementById('profile-name');
        this.profilePhone = document.getElementById('profile-phone');
        this.profileId = document.getElementById('profile-id');
        this.logoutBtn = document.getElementById('logout-btn');
        this.deleteAccountBtn = document.getElementById('delete-account-btn');
        this.enableNotificationBtn = document.getElementById('enable-notification-btn');

        // Toast Container
        this.toastBox = document.getElementById('toast-box');
    }

    initTheme() {
        const saved = localStorage.getItem('simplechat_theme') || 'light';
        this.applyTheme(saved);
    }

    applyTheme(theme) {
        const isDark = theme === 'dark';
        document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
        localStorage.setItem('simplechat_theme', isDark ? 'dark' : 'light');

        this.themeToggleBtns.forEach((btn) => {
            const sun = btn.querySelector('.icon-sun');
            const moon = btn.querySelector('.icon-moon');
            if (sun && moon) {
                sun.classList.toggle('hidden', isDark);
                moon.classList.toggle('hidden', !isDark);
            }
        });
    }

    toggleTheme() {
        const current = document.documentElement.getAttribute('data-theme') || 'light';
        this.applyTheme(current === 'dark' ? 'light' : 'dark');
    }

    bindEvents() {
        // Global Auth Expired listener
        window.addEventListener('auth:expired', () => {
            this.showToast('Sesi telah berakhir. Silakan login kembali.', 'error');
            this.showAuthScreen('login');
        });

        // Open sender chat when user clicks a desktop or Service Worker notification
        window.addEventListener('notification:open-chat', (e) => {
            this.openChatFromNotification(e.detail || {});
        });

        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.addEventListener('message', (event) => {
                if (event.data?.type === 'OPEN_CHAT') {
                    this.openChatFromNotification(event.data.payload || {});
                }
            });
        }

        // Theme Toggles
        this.themeToggleBtns.forEach((btn) => {
            btn.onclick = () => this.toggleTheme();
        });

        // Password visibility toggle
        document.querySelectorAll('.btn-toggle-pwd').forEach((btn) => {
            btn.onclick = () => {
                const targetId = btn.getAttribute('data-target');
                const input = document.getElementById(targetId);
                if (input) {
                    input.type = input.type === 'password' ? 'text' : 'password';
                }
            };
        });

        // Registration profile photo preview & quick check
        if (this.regPhotoInput) {
            this.regPhotoInput.onchange = (e) => {
                const file = e.target.files[0];
                if (!file) {
                    this.regPhotoPreviewWrap?.classList.add('hidden');
                    return;
                }
                if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
                    this.showAuthError('Foto profil harus berformat JPG, PNG, atau WEBP.');
                    this.regPhotoInput.value = '';
                    this.regPhotoPreviewWrap?.classList.add('hidden');
                    return;
                }
                if (file.size > MAX_IMAGE_BYTES) {
                    this.showAuthError('Ukuran foto profil maksimal 2 MB.');
                    this.regPhotoInput.value = '';
                    this.regPhotoPreviewWrap?.classList.add('hidden');
                    return;
                }
                const reader = new FileReader();
                reader.onload = (ev) => {
                    if (this.regPhotoPreview) this.regPhotoPreview.src = ev.target.result;
                    if (this.regPhotoName) this.regPhotoName.textContent = file.name;
                    this.regPhotoPreviewWrap?.classList.remove('hidden');
                };
                reader.readAsDataURL(file);
            };
        }

        // Auth Tabs
        this.tabLoginBtn.onclick = () => this.switchAuthTab('login');
        this.tabRegisterBtn.onclick = () => this.switchAuthTab('register');

        // Login Form Submit
        this.loginForm.onsubmit = async (e) => {
            e.preventDefault();
            await this.handleLogin();
        };

        // Register Form Submit
        this.registerForm.onsubmit = async (e) => {
            e.preventDefault();
            await this.handleRegister();
        };

        // Sidebar Navigation
        this.tabChatsBtn.onclick = () => this.switchSidebarTab('chats');
        this.tabContactsBtn.onclick = () => this.switchSidebarTab('contacts');
        this.tabProfileBtn.onclick = () => this.switchSidebarTab('profile');

        if (this.emptyGotoContactsBtn) {
            this.emptyGotoContactsBtn.onclick = () => this.switchSidebarTab('contacts');
        }

        // Real-time search filters
        if (this.chatSearchInput) {
            this.chatSearchInput.oninput = () => this.renderConversationsList(this.cachedConversations);
        }
        if (this.contactSearchInput) {
            this.contactSearchInput.oninput = () => this.renderContactsList(this.cachedContacts);
        }

        // Message Form Submit
        this.chatForm.onsubmit = async (e) => {
            e.preventDefault();
            await this.handleSendMessage();
        };

        // Image Attachment Input
        this.imageInput.onchange = (e) => this.handleImageSelect(e);
        this.removeImageBtn.onclick = () => this.clearSelectedImage();

        // Mobile Chat Back Button
        this.chatBackBtn.onclick = () => {
            this.chatArea.classList.remove('mobile-active');
            ChatService.setActivePartner(null);
            this.activePartner = null;
            this.lastMessageSignature = '';
        };

        // Contacts Modal
        this.openAddContactBtn.onclick = () => this.openContactModal();
        this.closeContactModalBtn.onclick = () => this.closeContactModal();
        if (this.cancelContactModalBtn) {
            this.cancelContactModalBtn.onclick = () => this.closeContactModal();
        }
        this.contactModal.onclick = (e) => {
            if (e.target === this.contactModal) this.closeContactModal();
        };
        this.contactForm.onsubmit = async (e) => {
            e.preventDefault();
            await this.handleSaveContact();
        };

        // Lightbox Modal
        if (this.closeLightboxBtn) {
            this.closeLightboxBtn.onclick = () => this.closeLightbox();
        }
        if (this.imageLightbox) {
            this.imageLightbox.onclick = (e) => {
                if (e.target === this.imageLightbox) this.closeLightbox();
            };
        }

        // Escape key closes modals
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                if (this.contactModal && !this.contactModal.classList.contains('hidden')) {
                    this.closeContactModal();
                }
                if (this.imageLightbox && !this.imageLightbox.classList.contains('hidden')) {
                    this.closeLightbox();
                }
            }
        });

        // Profile Actions
        this.logoutBtn.onclick = () => this.handleLogout();
        this.deleteAccountBtn.onclick = () => this.handleDeleteAccount();
        if (this.switchTabBtn) {
            this.switchTabBtn.onclick = () => this.handleLogoutTabOnly();
        }
        if (this.switchAccountHeaderBtn) {
            this.switchAccountHeaderBtn.onclick = () => this.handleLogoutTabOnly();
        }
        if (this.enableNotificationBtn) {
            this.enableNotificationBtn.onclick = async () => {
                const ok = await FcmService.requestPermissionAndRegister();
                if (ok) {
                    this.showToast('Notifikasi remote berhasil diaktifkan!', 'success');
                } else {
                    this.showToast('Izin notifikasi ditolak atau tidak didukung.', 'error');
                }
            };
        }
    }

    openLightbox(imageUrl) {
        if (!this.imageLightbox || !this.lightboxImg) {
            window.open(imageUrl, '_blank');
            return;
        }
        this.lightboxImg.src = imageUrl;
        if (this.lightboxOpenNew) {
            this.lightboxOpenNew.href = imageUrl;
        }
        this.imageLightbox.classList.remove('hidden');
    }

    closeLightbox() {
        if (this.imageLightbox) {
            this.imageLightbox.classList.add('hidden');
        }
        if (this.lightboxImg) {
            this.lightboxImg.src = '';
        }
    }

    showToast(message, type = 'info', onClick = null) {
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}${typeof onClick === 'function' ? ' toast-clickable' : ''}`;
        toast.textContent = message;

        const removeToast = () => {
            toast.classList.add('fade-out');
            setTimeout(() => toast.remove(), 300);
        };

        if (typeof onClick === 'function') {
            toast.title = 'Klik untuk membuka percakapan';
            toast.onclick = () => {
                onClick();
                toast.remove();
            };
        }

        this.toastBox.appendChild(toast);

        setTimeout(removeToast, typeof onClick === 'function' ? 5000 : 3500);
    }

    async checkAuth() {
        if (AuthService.isAuthenticated()) {
            try {
                const res = await AuthService.getProfile();
                this.currentUser = res.data;
                this.showMainScreen();
            } catch {
                this.showAuthScreen('login');
            }
        } else {
            this.showAuthScreen('login');
        }
    }

    showAuthScreen(tab = 'login') {
        document.title = 'Login — SimpleChat';
        ChatService.stopPolling();
        ChatService.setActivePartner(null);
        this.activePartner = null;
        this.lastMessageSignature = '';
        this.hasInitializedUnread = false;
        this.previousUnreadByUser = {};
        this.authScreen.classList.remove('hidden');
        this.mainScreen.classList.add('hidden');
        this.switchAuthTab(tab);
    }

    showMainScreen() {
        this.authScreen.classList.add('hidden');
        this.mainScreen.classList.remove('hidden');
        this.emptyChatPlaceholder.classList.remove('hidden');
        this.activeChatView.classList.add('hidden');
        this.renderProfile();
        this.loadConversations();
        this.loadContacts();

        if (this.pendingChatUserId) {
            const targetId = this.pendingChatUserId;
            this.pendingChatUserId = null;
            this.openChatByUserId(targetId);
            if (window.location.search.includes('chat=')) {
                const url = new URL(window.location.href);
                url.searchParams.delete('chat');
                window.history.replaceState({}, '', url.pathname + url.search);
            }
        }

        // Start periodic polling every 2.5 seconds (FR-11)
        ChatService.startPolling(
            (convs) => this.updateConversationsList(convs),
            (history) => this.updateActiveChatMessages(history)
        );
    }

    switchAuthTab(tab) {
        this.authAlert.className = 'alert hidden';
        const isLogin = tab === 'login';
        this.tabLoginBtn.classList.toggle('active', isLogin);
        this.tabRegisterBtn.classList.toggle('active', !isLogin);
        this.tabLoginBtn.setAttribute('aria-selected', String(isLogin));
        this.tabRegisterBtn.setAttribute('aria-selected', String(!isLogin));
        this.loginForm.classList.toggle('hidden', !isLogin);
        this.registerForm.classList.toggle('hidden', isLogin);
    }

    switchSidebarTab(tab) {
        this.tabChatsBtn.classList.toggle('active', tab === 'chats');
        this.tabContactsBtn.classList.toggle('active', tab === 'contacts');
        this.tabProfileBtn.classList.toggle('active', tab === 'profile');

        this.panelChats.classList.toggle('hidden', tab !== 'chats');
        this.panelContacts.classList.toggle('hidden', tab !== 'contacts');
        this.panelProfile.classList.toggle('hidden', tab !== 'profile');

        if (tab === 'contacts') {
            this.loadContacts();
        } else if (tab === 'chats') {
            this.loadConversations();
        }
    }

    // --- Authentication Handlers ---
    async handleLogin() {
        const phone = document.getElementById('login-phone').value;
        const password = document.getElementById('login-password').value;

        const valPhone = AuthService.validatePhone(phone);
        if (!valPhone.valid) {
            this.showAuthError(valPhone.message);
            return;
        }

        if (!password) {
            this.showAuthError('Password wajib diisi.');
            return;
        }

        try {
            const res = await AuthService.login(phone, password);
            this.currentUser = res.data.user;
            this.showToast('Login berhasil! Selamat datang.', 'success');
            this.loginForm.reset();
            this.showMainScreen();
        } catch (err) {
            this.showAuthError(err.message || 'Gagal login. Periksa nomor HP dan password.');
        }
    }

    async handleRegister() {
        const name = document.getElementById('reg-name').value;
        const phone = document.getElementById('reg-phone').value;
        const password = document.getElementById('reg-password').value;
        const photoFile = this.regPhotoInput?.files[0];

        const valName = AuthService.validateName(name);
        if (!valName.valid) {
            this.showAuthError(valName.message);
            return;
        }

        const valPhone = AuthService.validatePhone(phone);
        if (!valPhone.valid) {
            this.showAuthError(valPhone.message);
            return;
        }

        const valPwd = AuthService.validatePassword(password);
        if (!valPwd.valid) {
            this.showAuthError(valPwd.message);
            return;
        }

        const formData = new FormData();
        formData.append('name', name);
        formData.append('phone', phone);
        formData.append('password', password);
        if (photoFile) {
            formData.append('photo', photoFile);
        }

        try {
            await AuthService.register(formData);
            this.showToast('Registrasi berhasil! Silakan masuk.', 'success');
            this.registerForm.reset();
            this.regPhotoPreviewWrap?.classList.add('hidden');
            this.switchAuthTab('login');
        } catch (err) {
            this.showAuthError(err.message || 'Gagal registrasi.');
        }
    }

    showAuthError(msg) {
        this.authAlert.textContent = msg;
        this.authAlert.className = 'alert alert-error';
    }

    handleLogout() {
        if (confirm('Apakah Anda yakin ingin keluar dari akun ini?')) {
            AuthService.logout();
            this.currentUser = null;
            this.showAuthScreen('login');
        }
    }

    handleLogoutTabOnly() {
        ApiClient.clearTabAuth();
        this.currentUser = null;
        this.showAuthScreen('login');
        this.showToast('Akun di tab ini berhasil keluar. Silakan login akun lain.', 'info');
    }

    async handleDeleteAccount() {
        if (confirm('PERINGATAN: Hapus akun secara permanen? Semua pesan dan kontak Anda akan ikut terhapus.')) {
            try {
                await AuthService.deleteAccount();
                this.showToast('Akun berhasil dihapus secara permanen.', 'info');
                this.showAuthScreen('login');
            } catch (err) {
                this.showToast(err.message || 'Gagal menghapus akun', 'error');
            }
        }
    }

    // --- Profile Panel ---
    renderProfile() {
        if (!this.currentUser) return;
        this.profileName.textContent = this.currentUser.name;
        this.profilePhone.textContent = this.currentUser.phone;
        this.profileId.textContent = this.currentUser.id;

        if (this.userActiveLabel) {
            this.userActiveLabel.textContent = `${this.currentUser.name} (${this.currentUser.phone})`;
        }
        document.title = `${this.currentUser.name} — SimpleChat`;

        if (this.currentUser.photo_path) {
            this.profileAvatar.src = resolveImageUrl(this.currentUser.photo_path);
            this.profileAvatar.onerror = () => {
                this.profileAvatar.onerror = null;
                this.profileAvatar.src = buildAvatarPlaceholderSvg(this.currentUser.name, 88);
            };
        } else {
            this.profileAvatar.src = buildAvatarPlaceholderSvg(this.currentUser.name, 88);
        }
    }

    // --- Conversations List & Eager Loading (FR-10, FR-23) ---
    async loadConversations() {
        try {
            const convs = await ChatService.getConversations();
            this.updateConversationsList(convs);
        } catch (err) {
            console.error('Failed to load conversations:', err);
        }
    }

    updateConversationsList(convs) {
        this.cachedConversations = convs;

        // Calculate total unread & trigger notification for new incoming messages in background chats
        let totalUnread = 0;
        const nextUnreadMap = {};

        convs.forEach((c) => {
            const unread = Number(c.unread_count) || 0;
            totalUnread += unread;
            nextUnreadMap[c.user_id] = unread;

            if (
                this.hasInitializedUnread &&
                unread > (this.previousUnreadByUser[c.user_id] || 0) &&
                (!this.activePartner || this.activePartner.id !== c.user_id)
            ) {
                const snippet = c.last_message?.body || (c.last_message?.image_path ? '📷 Mengirim foto' : 'Pesan baru');
                const notifPayload = {
                    partnerId: c.user_id,
                    displayName: c.display_name,
                    phone: c.phone,
                    photoPath: c.photo_path,
                };
                const openSenderChat = () => this.openChatFromNotification(notifPayload);

                FcmService.playNotificationSound();
                FcmService.showLocalNotification(
                    `Pesan baru dari ${c.display_name}`,
                    {
                        body: snippet,
                        tag: `chat-${c.user_id}`,
                        data: notifPayload,
                    },
                    openSenderChat
                );
                this.showToast(`💬 ${c.display_name}: ${snippet}`, 'info', openSenderChat);
            }
        });

        this.previousUnreadByUser = nextUnreadMap;
        this.hasInitializedUnread = true;

        if (this.totalUnreadBadge) {
            this.totalUnreadBadge.textContent = totalUnread > 99 ? '99+' : String(totalUnread);
            this.totalUnreadBadge.classList.toggle('hidden', totalUnread === 0);
        }

        this.renderConversationsList(convs);
    }

    renderConversationsList(convs) {
        const keyword = (this.chatSearchInput?.value || '').trim().toLowerCase();
        const filtered = keyword
            ? convs.filter((c) =>
                (c.display_name || '').toLowerCase().includes(keyword) ||
                (c.phone || '').toLowerCase().includes(keyword) ||
                (c.last_message?.body || '').toLowerCase().includes(keyword)
            )
            : convs;

        this.conversationsList.innerHTML = '';

        if (filtered.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = keyword
                ? 'Tidak ada percakapan yang cocok dengan pencarian.'
                : 'Belum ada percakapan. Mulai kirim pesan dari daftar kontak!';
            this.conversationsList.appendChild(empty);
            return;
        }

        const activeId = ChatService.getActivePartner();
        filtered.forEach((c) => {
            const el = ChatService.createConversationElement(
                c,
                c.user_id === activeId,
                (selected) => this.openChatWithUser(selected.user_id, selected.display_name, selected.phone, selected.photo_path)
            );
            this.conversationsList.appendChild(el);
        });

        observeLazyImages(this.conversationsList);
    }

    async openChatFromNotification(payload = {}) {
        if (!this.currentUser) {
            this.pendingChatUserId = payload.partnerId || payload.sender_id || payload.partner_id || null;
            return;
        }

        const partnerId = payload.partnerId || payload.sender_id || payload.partner_id;
        if (!partnerId) return;

        this.switchSidebarTab('chats');

        if (payload.displayName) {
            await this.openChatWithUser(
                partnerId,
                payload.displayName,
                payload.phone || '',
                payload.photoPath || null
            );
            return;
        }

        await this.openChatByUserId(partnerId);
    }

    async openChatByUserId(userId) {
        if (!userId || !this.currentUser) return;
        this.switchSidebarTab('chats');

        const conv = this.cachedConversations.find((c) => c.user_id === userId);
        if (conv) {
            await this.openChatWithUser(conv.user_id, conv.display_name, conv.phone, conv.photo_path);
            return;
        }

        const contact = this.cachedContacts.find((c) => c.contact_user_id === userId);
        if (contact) {
            await this.openChatWithUser(contact.contact_user_id, contact.alias_name, contact.user_phone, contact.photo_path);
            return;
        }

        try {
            const history = await ChatService.getMessageHistory(userId);
            if (history.partner) {
                await this.openChatWithUser(
                    history.partner.id,
                    history.partner.name,
                    history.partner.phone,
                    history.partner.photo_path
                );
            }
        } catch (err) {
            this.showToast('Gagal membuka chat dari notifikasi: ' + err.message, 'error');
        }
    }

    // --- Active Chat View (FR-08, FR-09, FR-11) ---
    async openChatWithUser(userId, displayName, phone, photoPath) {
        this.activePartner = { id: userId, name: displayName, phone, photo_path: photoPath };
        ChatService.setActivePartner(userId);
        this.lastMessageSignature = '';

        // Mobile responsive switch
        this.chatArea.classList.add('mobile-active');
        this.emptyChatPlaceholder.classList.add('hidden');
        this.activeChatView.classList.remove('hidden');

        // Header info
        this.chatPartnerName.textContent = displayName;
        this.chatPartnerPhone.textContent = phone;
        if (photoPath) {
            this.chatPartnerAvatar.src = resolveImageUrl(photoPath);
            this.chatPartnerAvatar.onerror = () => {
                this.chatPartnerAvatar.onerror = null;
                this.chatPartnerAvatar.src = buildAvatarPlaceholderSvg(displayName, 42);
            };
        } else {
            this.chatPartnerAvatar.src = buildAvatarPlaceholderSvg(displayName, 42);
        }

        // Highlight active conversation in sidebar
        const convItems = this.conversationsList.querySelectorAll('.conv-item');
        convItems.forEach((el) => el.classList.toggle('active', el.dataset.userId === userId));

        // Load messages history
        try {
            const history = await ChatService.getMessageHistory(userId);
            const messages = history.messages || [];
            this.lastMessageSignature = this.buildMessageSignature(messages);
            this.renderMessages(messages, true);
            this.loadConversations();
        } catch (err) {
            this.showToast('Gagal memuat riwayat pesan: ' + err.message, 'error');
        }
    }

    buildMessageSignature(messages) {
        if (!messages || messages.length === 0) return 'empty';
        return messages.map((m) => `${m.id}:${m.read_at ? 1 : 0}`).join('|');
    }

    renderMessages(messages, forceScrollBottom = false) {
        const distFromBottom =
            this.messagesContainer.scrollHeight -
            this.messagesContainer.scrollTop -
            this.messagesContainer.clientHeight;
        const shouldScroll = forceScrollBottom || distFromBottom < 120;

        this.messagesContainer.innerHTML = '';
        if (messages.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = 'Belum ada pesan. Sapa lawan bicara Anda sekarang!';
            this.messagesContainer.appendChild(empty);
            return;
        }

        let lastDateLabel = '';
        messages.forEach((m) => {
            const dateLabel = ChatService.formatDateLabel(m.created_at);
            if (dateLabel && dateLabel !== lastDateLabel) {
                const divider = document.createElement('div');
                divider.className = 'date-divider';
                divider.textContent = dateLabel;
                this.messagesContainer.appendChild(divider);
                lastDateLabel = dateLabel;
            }

            const bubble = ChatService.createMessageBubble(
                m,
                this.currentUser.id,
                (url) => this.openLightbox(url)
            );
            this.messagesContainer.appendChild(bubble);
        });

        observeLazyImages(this.messagesContainer);
        if (shouldScroll) {
            this.scrollChatToBottom();
        }
    }

    updateActiveChatMessages(history) {
        if (!this.activePartner || history.partner?.id !== this.activePartner.id) return;
        const messages = history.messages || [];
        const newSig = this.buildMessageSignature(messages);

        if (newSig === this.lastMessageSignature) {
            return;
        }

        const prevCount = this.messagesContainer.querySelectorAll('.message-wrap').length;
        this.lastMessageSignature = newSig;
        this.renderMessages(messages, messages.length > prevCount);

        // Play notification sound and show desktop notification when a genuinely new incoming message arrives
        if (messages.length > prevCount) {
            const lastMsg = messages[messages.length - 1];
            if (lastMsg && lastMsg.sender_id !== this.currentUser.id) {
                FcmService.playNotificationSound();
                const preview = lastMsg.body || (lastMsg.image_path ? '📷 [Foto]' : 'Pesan baru diterima');
                const notifPayload = {
                    partnerId: this.activePartner.id,
                    displayName: this.activePartner.name,
                    phone: this.activePartner.phone,
                    photoPath: this.activePartner.photo_path,
                };
                FcmService.showLocalNotification(
                    'Pesan baru dari ' + (this.activePartner?.name || 'Seseorang'),
                    {
                        body: preview,
                        tag: `chat-${this.activePartner.id}`,
                        data: notifPayload,
                    },
                    () => this.openChatFromNotification(notifPayload)
                );
            }
        }
    }

    scrollChatToBottom() {
        this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
    }

    formatFileSize(bytes) {
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    }

    handleImageSelect(e) {
        const file = e.target.files[0];
        if (!file) return;

        if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
            this.showToast('Hanya file gambar JPG, PNG, atau WEBP yang diperbolehkan.', 'error');
            this.clearSelectedImage();
            return;
        }

        if (file.size > MAX_IMAGE_BYTES) {
            this.showToast('Ukuran gambar tidak boleh melebihi 2 MB.', 'error');
            this.clearSelectedImage();
            return;
        }

        const reader = new FileReader();
        reader.onload = (event) => {
            this.imagePreviewImg.src = event.target.result;
            if (this.imagePreviewName) {
                this.imagePreviewName.textContent = file.name;
            }
            if (this.imagePreviewSize) {
                this.imagePreviewSize.textContent = `${this.formatFileSize(file.size)} • Siap dikirim`;
            }
            this.imagePreviewBox.classList.remove('hidden');
        };
        reader.readAsDataURL(file);
    }

    clearSelectedImage() {
        this.imageInput.value = '';
        this.imagePreviewImg.src = '';
        if (this.imagePreviewName) {
            this.imagePreviewName.textContent = '';
        }
        if (this.imagePreviewSize) {
            this.imagePreviewSize.textContent = '';
        }
        this.imagePreviewBox.classList.add('hidden');
    }

    async handleSendMessage() {
        if (!this.activePartner) return;

        const body = this.messageInput.value.trim();
        const imageFile = this.imageInput.files[0];

        if (!body && !imageFile) {
            return;
        }

        if (this.sendMessageBtn) this.sendMessageBtn.disabled = true;

        try {
            await ChatService.sendMessage(this.activePartner.id, body, imageFile);
            this.messageInput.value = '';
            this.clearSelectedImage();

            // Refresh chat immediately
            const history = await ChatService.getMessageHistory(this.activePartner.id);
            const messages = history.messages || [];
            this.lastMessageSignature = this.buildMessageSignature(messages);
            this.renderMessages(messages, true);
            this.loadConversations();
        } catch (err) {
            this.showToast(err.message || 'Gagal mengirim pesan', 'error');
        } finally {
            if (this.sendMessageBtn) this.sendMessageBtn.disabled = false;
            this.messageInput.focus();
        }
    }

    // --- Contacts Panel & Modal ---
    async loadContacts() {
        try {
            const contacts = await ContactsService.getContacts();
            this.cachedContacts = contacts;
            this.renderContactsList(contacts);
        } catch (err) {
            console.error('Failed to load contacts:', err);
        }
    }

    renderContactsList(contacts) {
        const keyword = (this.contactSearchInput?.value || '').trim().toLowerCase();
        const filtered = keyword
            ? contacts.filter((c) =>
                (c.alias_name || '').toLowerCase().includes(keyword) ||
                (c.user_name || '').toLowerCase().includes(keyword) ||
                (c.user_phone || '').toLowerCase().includes(keyword)
            )
            : contacts;

        this.contactsList.innerHTML = '';
        if (filtered.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = keyword
                ? 'Kontak tidak ditemukan.'
                : 'Belum ada kontak. Klik "+ Tambah Kontak" untuk menambahkan teman!';
            this.contactsList.appendChild(empty);
            return;
        }

        filtered.forEach((c) => {
            const el = ContactsService.createContactElement(
                c,
                (selected) => this.openChatWithUser(selected.contact_user_id, selected.alias_name, selected.user_phone, selected.photo_path),
                (editTarget) => this.openContactModal(editTarget),
                (delTarget) => this.handleDeleteContact(delTarget)
            );
            this.contactsList.appendChild(el);
        });

        observeLazyImages(this.contactsList);
    }

    openContactModal(contact = null) {
        this.contactModalAlert.className = 'alert hidden';
        if (contact) {
            this.contactModalTitle.textContent = 'Ubah Kontak';
            this.contactModalId.value = contact.id;
            this.contactModalPhone.value = contact.user_phone;
            this.contactModalAlias.value = contact.alias_name;
        } else {
            this.contactModalTitle.textContent = 'Tambah Kontak';
            this.contactModalId.value = '';
            this.contactForm.reset();
        }
        this.contactModal.classList.remove('hidden');
        this.contactModalPhone.focus();
    }

    closeContactModal() {
        this.contactModal.classList.add('hidden');
    }

    async handleSaveContact() {
        const id = this.contactModalId.value;
        const phone = this.contactModalPhone.value.trim();
        const alias = this.contactModalAlias.value.trim();

        const valPhone = AuthService.validatePhone(phone);
        if (!valPhone.valid) {
            this.showContactModalError(valPhone.message);
            return;
        }

        if (id && !alias) {
            this.showContactModalError('Nama alias tidak boleh dikosongkan saat mengubah kontak.');
            return;
        }

        if (alias) {
            const valAlias = AuthService.validateName(alias);
            if (!valAlias.valid) {
                this.showContactModalError(valAlias.message);
                return;
            }
        }

        try {
            if (id) {
                await ContactsService.updateContact(id, alias, phone);
                this.showToast('Kontak berhasil diperbarui', 'success');
            } else {
                await ContactsService.addContact(phone, alias);
                this.showToast('Kontak berhasil ditambahkan', 'success');
            }
            this.closeContactModal();
            this.loadContacts();
            this.loadConversations();
        } catch (err) {
            this.showContactModalError(err.message || 'Gagal menyimpan kontak');
        }
    }

    showContactModalError(msg) {
        this.contactModalAlert.textContent = msg;
        this.contactModalAlert.className = 'alert alert-error';
    }

    async handleDeleteContact(contact) {
        if (confirm(`Hapus kontak "${contact.alias_name}"?`)) {
            try {
                await ContactsService.deleteContact(contact.id);
                this.showToast('Kontak berhasil dihapus', 'info');
                this.loadContacts();
                this.loadConversations();
            } catch (err) {
                this.showToast(err.message || 'Gagal menghapus kontak', 'error');
            }
        }
    }

    // --- Progressive Web App (PWA) Initialization (FR-28) ---
    initPwa() {
        if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('./sw.js')
                    .then((reg) => {
                        console.log('PWA ServiceWorker registered successfully:', reg.scope);
                    })
                    .catch((err) => {
                        console.warn('PWA ServiceWorker registration failed:', err);
                    });
            });
        }
    }
}

// Instantiate on DOMContentLoaded
document.addEventListener('DOMContentLoaded', () => {
    window.app = new App();
});
