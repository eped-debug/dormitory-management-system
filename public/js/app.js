// app.js - Frontend Controller for Standalone Dormitory Management System
// Controls UX/UI, Multi-Dorm State, Modals, Tab Navigation, Charts & API Integrations

const App = {
    token: localStorage.getItem('dorm_token') || null,
    currentUser: null,
    dorms: [],
    currentDorm: null,
    rooms: [],
    tenants: [],
    registrations: [],
    meters: [],
    invoices: [],
    payments: [],
    repairs: [],
    staff: [],
    roomTypes: [],
    currentView: 'dashboard',
    charts: {},

    // Initialize Application
    async init() {
        console.log('🚀 Initializing DormDesk Standalone System...');

        // Setup default month picker values (Current Month YYYY-MM)
        const currentMonth = DormDates.month();
        const setCycle = (id) => {
            const el = document.getElementById(id);
            if (el) el.value = currentMonth;
        };
        setCycle('meter-cycle-input');
        setCycle('invoice-cycle-input');
        setCycle('payment-cycle-input');

        // Setup default dates
        const changePriceMonth = document.getElementById('change-price-effective-month');
        if (changePriceMonth) changePriceMonth.value = DormDates.day();
        const commonRatesMonth = document.getElementById('edit-rate-effective-month');
        if (commonRatesMonth)
            commonRatesMonth.value = new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Bangkok',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).format(new Date());

        // Setup Sidebar click listeners
        document.querySelectorAll('.sidebar .nav-item[data-view]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const view = btn.getAttribute('data-view');
                this.switchView(view);
            });
        });

        // Switch Dormitory Button
        const switchBtn = document.getElementById('btn-switch-dorm');
        if (switchBtn) {
            switchBtn.addEventListener('click', () => {
                this.showDormSelectScreen();
            });
        }

        // Logout Button
        const logoutBtn = document.getElementById('btn-logout');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', () => this.logout());
        }

        // Check authentication state
        if (this.token) {
            try {
                await this.loadCurrentUser();
                await this.loadDormitories();
            } catch (err) {
                console.error('Session restore failed:', err);
                this.logout();
            }
        } else {
            this.showLandingPage();
        }
    },

    // -------------------------------------------------------------
    // API Helper with JWT Authorization
    // -------------------------------------------------------------
    async api(endpoint, options = {}) {
        const { quietError = false, ...requestOptions } = options;
        const headers = {
            'Content-Type': 'application/json',
            ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
            ...options.headers,
        };

        try {
            const res = await fetch(endpoint, { ...requestOptions, headers });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'เกิดข้อผิดพลาดในการเชื่อมต่อกับเซิร์ฟเวอร์');
            }
            return data;
        } catch (err) {
            if (!quietError) this.showToast(err.message, 'error');
            throw err;
        }
    },

    // Toast Notification System
    showToast(message, type = 'info') {
        const container = document.getElementById('toast-container');
        if (!container) return;

        const toast = document.createElement('div');
        toast.className = `toast-message toast-${type}`;

        let icon = 'info';
        if (type === 'success') icon = 'check_circle';
        if (type === 'error') icon = 'error';
        if (type === 'warning') icon = 'warning';

        toast.innerHTML = `
            <span class="material-symbols-outlined">${icon}</span>
            <span>${message}</span>
        `;
        container.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateX(100%)';
            setTimeout(() => toast.remove(), 300);
        }, 4000);
    },

    // -------------------------------------------------------------
    // Navigation & Screen Control
    // -------------------------------------------------------------
    showLandingPage() {
        document.getElementById('landing-page').style.display = 'block';
        document.getElementById('dorm-select-screen').style.display = 'none';
        document.getElementById('app-layout').style.display = 'none';
    },

    showDormSelectScreen() {
        document.getElementById('landing-page').style.display = 'none';
        document.getElementById('dorm-select-screen').style.display = 'block';
        document.getElementById('app-layout').style.display = 'none';
        this.renderDormCards();
    },

    showAppLayout() {
        document.getElementById('landing-page').style.display = 'none';
        document.getElementById('dorm-select-screen').style.display = 'none';
        document.getElementById('app-layout').style.display = 'flex';
        this.updateDormHeaderFooter();
        this.applyPermissions();
        this.switchView(this.allowedViews?.[0] || 'dashboard');
    },

    switchView(viewName) {
        if (this.allowedViews && !this.allowedViews.includes(viewName)) return;
        this.currentView = viewName;

        // Update sidebar active button
        document.querySelectorAll('.sidebar .nav-item[data-view]').forEach((btn) => {
            if (btn.getAttribute('data-view') === viewName) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });

        // Hide all views
        document.querySelectorAll('.app-view').forEach((v) => (v.style.display = 'none'));

        // Show target view
        const targetView = document.getElementById(`view-${viewName}`);
        if (targetView) targetView.style.display = 'block';

        // Update page heading
        const headingMap = {
            dashboard: 'แดชบอร์ดภาพรวม',
            rooms: 'ข้อมูลห้องพัก & ส่วนกลาง',
            tenants: 'ข้อมูลผู้เช่า & ตรวจสอบการลงทะเบียน',
            meters: 'บันทึกมิเตอร์น้ำและไฟฟ้า',
            invoices: 'สร้างบิล & ใบแจ้งหนี้',
            repairs: 'ระบบรับเรื่องแจ้งซ่อมและนัดหมายช่าง',
            staff: 'จัดการเจ้าหน้าที่และกำหนดสิทธิ์การเข้าถึง',
            payments: 'ตรวจสอบหลักฐานการชำระเงิน (สลิปโอนเงิน)',
            settings: 'ตั้งค่าหอพัก & บัญชีการรับเงิน',
        };
        const headingEl = document.getElementById('page-heading');
        if (headingEl) headingEl.innerText = headingMap[viewName] || 'ระบบจัดการหอพัก';

        // Load specific view data
        if (viewName === 'dashboard') this.loadDashboard();
        if (viewName === 'rooms') this.loadRooms();
        if (viewName === 'tenants') this.loadTenants();
        if (viewName === 'meters') this.loadMeters();
        if (viewName === 'invoices') this.loadInvoices();
        if (viewName === 'repairs') this.loadRepairs();
        if (viewName === 'staff') this.loadStaff();
        if (viewName === 'payments') this.loadPayments();
        if (viewName === 'settings') this.loadSettings();
    },

    updateDormHeaderFooter() {
        if (!this.currentDorm) return;

        // Topbar
        const infoEl = document.getElementById('topbar-dorm-info');
        if (infoEl) {
            infoEl.innerText = `${this.currentDorm.name} | ${this.currentDorm.address} ${this.currentDorm.phone ? '| โทร. ' + this.currentDorm.phone : ''}`;
        }

        // Sidebar current dorm box
        const sideDormName = document.getElementById('sidebar-current-dorm-name');
        if (sideDormName) sideDormName.innerText = this.currentDorm.name;

        // Footer
        const fName = document.getElementById('footer-dorm-name');
        if (fName) fName.innerText = this.currentDorm.name;
        const fAddr = document.getElementById('footer-dorm-address');
        if (fAddr) fAddr.innerText = `ที่อยู่: ${this.currentDorm.address}`;
        const fPhone = document.getElementById('footer-dorm-phone');
        if (fPhone) fPhone.innerText = this.currentDorm.phone ? `โทรศัพท์: ${this.currentDorm.phone}` : '';
    },

    // -------------------------------------------------------------
    // Authentication Handlers
    // -------------------------------------------------------------
    showAuthModal(tab = 'login') {
        this.switchAuthTab(tab);
        this.openModal('auth-modal');
    },

    switchAuthTab(tab) {
        const btnLogin = document.getElementById('auth-tab-login');
        const btnReg = document.getElementById('auth-tab-register');
        const formLogin = document.getElementById('form-login');
        const formReg = document.getElementById('form-register');
        const title = document.getElementById('auth-modal-title');

        if (tab === 'login') {
            btnLogin.classList.add('active');
            btnReg.classList.remove('active');
            formLogin.style.display = 'block';
            formReg.style.display = 'none';
            title.innerText = 'เข้าสู่ระบบเจ้าของหอพัก';
        } else {
            btnLogin.classList.remove('active');
            btnReg.classList.add('active');
            formLogin.style.display = 'none';
            formReg.style.display = 'block';
            title.innerText = 'ลงทะเบียนบัญชีเจ้าของหอพัก';
        }
    },

    async handleLogin(e) {
        e.preventDefault();
        const email = document.getElementById('login-email').value;
        const password = document.getElementById('login-password').value;

        try {
            const data = await this.api('/api/auth/login', {
                method: 'POST',
                body: JSON.stringify({ email, password }),
            });

            this.token = data.token;
            localStorage.setItem('dorm_token', this.token);
            this.currentUser = data.admin;
            this.showToast('เข้าสู่ระบบสำเร็จ ยินดีต้อนรับ!', 'success');
            this.closeModal('auth-modal');
            await this.loadDormitories();
        } catch (err) {
            // Toast already shown in api helper
        }
    },

    async handleRegister(e) {
        e.preventDefault();
        const full_name = document.getElementById('reg-name').value;
        const email = document.getElementById('reg-email').value;
        const phone = document.getElementById('reg-phone').value;
        const password = document.getElementById('reg-password').value;
        const confirm_password = document.getElementById('reg-confirm-password').value;

        if (password !== confirm_password) {
            this.showToast('รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน', 'warning');
            return;
        }

        try {
            const data = await this.api('/api/auth/register', {
                method: 'POST',
                body: JSON.stringify({ full_name, email, phone, password, confirm_password }),
            });

            this.token = data.token;
            localStorage.setItem('dorm_token', this.token);
            this.currentUser = data.admin;
            this.showToast('ลงทะเบียนสำเร็จเรียบร้อยแล้ว!', 'success');
            this.closeModal('auth-modal');
            await this.loadDormitories();
        } catch (err) {
            // Handled
        }
    },

    async loadCurrentUser() {
        const data = await this.api('/api/auth/me');
        this.currentUser = data.admin;
        const avatar = document.getElementById('user-avatar');
        if (avatar && this.currentUser.full_name) {
            avatar.innerText = this.currentUser.full_name.substring(0, 2).toUpperCase();
        }
        const nameEl = document.getElementById('user-display-name');
        if (nameEl) nameEl.innerText = this.currentUser.full_name;
        const emailEl = document.getElementById('user-display-email');
        if (emailEl) emailEl.innerText = this.currentUser.email;
    },

    logout() {
        this.token = null;
        this.currentUser = null;
        this.currentDorm = null;
        localStorage.removeItem('dorm_token');
        this.showToast('ออกจากระบบเรียบร้อยแล้ว', 'info');
        this.showLandingPage();
    },

    // -------------------------------------------------------------
    // Dormitories Management & 2-Step Wizard
    // -------------------------------------------------------------
    async loadDormitories() {
        const data = await this.api('/api/dormitories');
        this.dorms = data.dormitories || [];
        if (this.currentUser?.role === 'staff') {
            this.currentDorm = this.dorms[0] || null;
            if (this.currentDorm) this.showAppLayout();
            else {
                this.showLandingPage();
                this.showToast('ยังไม่มีหอพักที่ได้รับสิทธิ์', 'warning');
            }
            return;
        }

        if (this.dorms.length === 0) {
            this.showDormSelectScreen();
            this.openWizard();
        } else if (!this.currentDorm) {
            this.showDormSelectScreen();
        } else {
            // Refresh current dorm
            const fresh = this.dorms.find((d) => d.dorm_id === this.currentDorm.dorm_id);
            if (fresh) this.currentDorm = fresh;
            this.showAppLayout();
        }
    },

    renderDormCards() {
        const container = document.getElementById('dorm-cards-container');
        if (!container) return;

        if (this.dorms.length === 0) {
            container.innerHTML = `
                <div class="empty-state-box" style="grid-column: 1 / -1;">
                    <div class="empty-state-icon">
                        <span class="material-symbols-outlined">add_business</span>
                    </div>
                    <h3 style="font-size: 18px; font-weight: 700;">ยังไม่มีหอพักในระบบ</h3>
                    <p style="color: var(--text-muted); font-size: 14px; margin: 8px 0 20px;">
                        เริ่มต้นด้วยการสร้างหอพักแรกของคุณผ่านวิซาร์ด 2 ขั้นตอน
                    </p>
                    <button class="btn btn-primary btn-lg" onclick="App.openWizard()">
                        <span class="material-symbols-outlined">add</span> สร้างหอพักแรกของคุณ
                    </button>
                </div>
            `;
            return;
        }

        let html = '';
        this.dorms.forEach((d) => {
            const occRate = d.total_rooms > 0 ? Math.round((d.occupied_rooms / d.total_rooms) * 100) : 0;
            html += `
                <div class="dorm-card" onclick="App.selectDorm(${d.dorm_id})">
                    <span class="dorm-card-badge">${occRate}% เข้าพัก</span>
                    <div class="dorm-card-name">${d.name}</div>
                    <div class="dorm-card-address">${d.address} ${d.phone ? '<br>โทร. ' + d.phone : ''}</div>
                    <div class="dorm-card-stats">
                        <span><span class="material-symbols-outlined" style="font-size: 16px; vertical-align: text-bottom;">meeting_room</span> ${d.occupied_rooms} / ${d.total_rooms} ห้อง</span>
                        <span><span class="material-symbols-outlined" style="font-size: 16px; vertical-align: text-bottom; color: var(--success);">chat</span> ${d.channel_id ? 'LINE OA เชื่อมต่อแล้ว' : 'ยังไม่ผูก LINE'}</span>
                    </div>
                </div>
            `;
        });

        // Add New Dorm Card
        html += `
            <div class="dorm-card" style="border: 2px dashed var(--primary); background: #f8fafc; display: flex; align-items: center; justify-content: center; text-align: center; min-height: 180px;" onclick="App.openWizard()">
                <div>
                    <span class="material-symbols-outlined" style="font-size: 40px; color: var(--primary);">add_circle</span>
                    <div style="font-weight: 700; color: var(--primary); margin-top: 8px;">สร้างหอพักใหม่</div>
                    <div style="font-size: 12px; color: var(--text-muted);">วิซาร์ด 2 ขั้นตอน</div>
                </div>
            </div>
        `;

        container.innerHTML = html;
    },

    async selectDorm(dormId) {
        const found = this.dorms.find((d) => d.dorm_id === dormId);
        if (found) {
            if (this.currentDorm?.dorm_id !== found.dorm_id) {
                this.rooms = [];
                this.meters = [];
                this.currentMeterPhotoBase64 = null;
                document.getElementById('meter-floor-select').innerHTML =
                    '<option value="all">ทุกชั้น</option>';
            }
            this.currentDorm = found;
            this.showToast(`กำลังเข้าจัดการ: ${found.name}`, 'info');
            this.showAppLayout();
        }
    },

    openWizard() {
        this.wizardStep = 1;
        this.updateWizardUI();
        this.openModal('wizard-modal');
    },

    updateWizardUI() {
        const step1 = document.getElementById('wizard-step-1');
        const step2 = document.getElementById('wizard-step-2');
        const ind1 = document.getElementById('step-ind-1');
        const ind2 = document.getElementById('step-ind-2');
        const btnPrev = document.getElementById('wiz-btn-prev');
        const btnNext = document.getElementById('wiz-btn-next');

        if (this.wizardStep === 1) {
            step1.style.display = 'block';
            step2.style.display = 'none';
            ind1.classList.add('active');
            ind2.classList.remove('active');
            btnPrev.style.display = 'none';
            btnNext.innerText = 'ถัดไป (ผูก LINE OA)';
        } else {
            step1.style.display = 'none';
            step2.style.display = 'block';
            ind1.classList.add('active');
            ind2.classList.add('active');
            btnPrev.style.display = 'block';
            btnNext.innerText = 'บันทึกและสร้างหอพัก';
        }
    },

    nextWizardStep() {
        if (this.wizardStep === 1) {
            const name = document.getElementById('wiz-dorm-name').value;
            const address = document.getElementById('wiz-dorm-address').value;
            const phone = document.getElementById('wiz-dorm-phone').value;

            if (!name || !address || !phone) {
                this.showToast('กรุณากรอกชื่อหอพัก ที่อยู่ และเบอร์โทรศัพท์ให้ครบถ้วน', 'warning');
                return;
            }
            this.wizardStep = 2;
            this.updateWizardUI();
        } else {
            this.submitWizard();
        }
    },

    prevWizardStep() {
        if (this.wizardStep === 2) {
            this.wizardStep = 1;
            this.updateWizardUI();
        }
    },

    addWizardRoomTypeRow() {
        const container = document.getElementById('wiz-room-types-list');
        const row = document.createElement('div');
        row.className = 'form-row wiz-room-type-item';
        row.style.marginBottom = '8px';
        row.innerHTML = `
            <div class="form-group flex-2">
                <input type="text" class="form-control wiz-rt-name" placeholder="ชื่อประเภทห้อง เช่น ห้องพัดลม">
            </div>
            <div class="form-group flex-1">
                <input type="number" class="form-control wiz-rt-price" placeholder="ค่าห้อง (บาท)" value="3000">
            </div>
            <button type="button" class="btn btn-sm btn-outline" style="height: 38px; margin-top: 24px;" onclick="this.parentElement.remove()">ลบ</button>
        `;
        container.appendChild(row);
    },

    addWizardAmenity() {
        const input = document.getElementById('wiz-new-amenity-input');
        const val = input.value.trim();
        if (!val) return;
        const container = document.getElementById('wiz-amenities-tags');
        const span = document.createElement('span');
        span.className = 'tag-chip';
        span.innerText = val;
        container.appendChild(span);
        input.value = '';
    },

    async submitWizard() {
        const name = document.getElementById('wiz-dorm-name').value;
        const address = document.getElementById('wiz-dorm-address').value;
        const phone = document.getElementById('wiz-dorm-phone').value;
        const promptpay_id = document.getElementById('wiz-dorm-promptpay').value;

        const electric_rate_per_unit = document.getElementById('wiz-rate-electric').value;
        const water_rate_per_unit = document.getElementById('wiz-rate-water').value;
        const water_rate_type = document.getElementById('wiz-water-type').value;
        const common_fee = document.getElementById('wiz-rate-common').value;

        // Collect room types
        const rtItems = [];
        document.querySelectorAll('.wiz-room-type-item').forEach((item) => {
            const n = item.querySelector('.wiz-rt-name').value.trim();
            const p = parseFloat(item.querySelector('.wiz-rt-price').value || 3500);
            if (n) rtItems.push({ name: n, room_rate: p });
        });

        // Collect amenities
        const amenities = [];
        document.querySelectorAll('#wiz-amenities-tags .tag-chip').forEach((chip) => {
            amenities.push(chip.innerText.trim());
        });

        // LINE OA

        try {
            const res = await this.api('/api/dormitories/wizard', {
                method: 'POST',
                body: JSON.stringify({
                    name,
                    address,
                    phone,
                    promptpay_id,
                    electric_rate_per_unit,
                    water_rate_per_unit,
                    water_rate_type,
                    common_fee,
                    room_types: rtItems,
                    amenities,
                    document_requirements: ['สำเนาบัตรประชาชน'],
                }),
            });

            this.showToast('สร้างหอพักใหม่สำเร็จ!', 'success');
            this.closeModal('wizard-modal');
            await this.loadDormitories();
            this.selectDorm(res.dorm_id);
        } catch (err) {
            // Handled
        }
    },

    // -------------------------------------------------------------
    // Dashboard & Chart.js Visualizations
    // -------------------------------------------------------------
    async loadDashboard() {
        if (!this.currentDorm) return;
        const cycle = document.getElementById('invoice-cycle-input')
            ? document.getElementById('invoice-cycle-input').value
            : null;

        try {
            const data = await this.api(
                `/api/dormitories/${this.currentDorm.dorm_id}/dashboard?billing_month=${cycle || ''}`,
            );
            const db = data.dashboard;

            // Stat Cards
            document.getElementById('dash-total-rooms').innerText = db.total_rooms;
            document.getElementById('dash-occupancy-rate').innerText = `${db.occupancy_rate}%`;
            document.getElementById('dash-occupied-rooms').innerText = db.occupied_rooms;
            document.getElementById('dash-vacant-rooms').innerText = db.vacant_rooms;
            document.getElementById('dash-revenue').innerText =
                `${Number(db.revenue_this_month).toLocaleString('th-TH', { hour12: false })} ฿`;
            document.getElementById('dash-pending-repairs').innerText =
                (db.repair_counts.pending || 0) + (db.repair_counts.in_progress || 0);

            // Month text
            const mTextEl = document.getElementById('payment-chart-month');
            if (mTextEl) mTextEl.innerText = `รอบเดือน ${cycle || 'ปัจจุบัน'}`;

            // 1. Payment Donut Wheel
            this.renderPaymentWheel(db.payment_amounts, db.payment_status_counts);

            // 2. Repairs Breakdown Chart
            this.renderRepairsChart(db.repair_counts);

            // 3. Monthly Utility Bar Chart
            this.renderUtilityChart(db.utility_history);
            this.renderEquipmentStats?.(db.repair_equipment || []);
        } catch (err) {
            console.error('Load dashboard error:', err);
        }
    },

    renderPaymentWheel(amounts, counts) {
        const ctx = document.getElementById('chart-payment-wheel');
        if (!ctx) return;
        if (this.charts.paymentWheel) this.charts.paymentWheel.destroy();

        const dataVals = [amounts.paid || 0, amounts.pending || 0, amounts.unpaid || 0];
        const hasData = dataVals.some((v) => v > 0);

        this.charts.paymentWheel = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: ['ชำระแล้ว', 'รอตรวจสอบ', 'รอชำระ'],
                datasets: [
                    {
                        data: hasData ? dataVals : [1, 0, 0],
                        backgroundColor: hasData ? ['#10b981', '#f59e0b', '#ef4444'] : ['#e2e8f0'],
                        borderWidth: 2,
                        borderColor: '#ffffff',
                    },
                ],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                },
                cutout: '72%',
            },
        });

        const leg = document.getElementById('payment-wheel-legend');
        if (leg) {
            leg.innerHTML = `
                <span style="color: #10b981;">● ชำระแล้ว: ${counts.paid || 0} ห้อง (${Number(amounts.paid || 0).toLocaleString()} ฿)</span>
                <span style="color: #f59e0b;">● รอตรวจ: ${counts.pending || 0} ห้อง (${Number(amounts.pending || 0).toLocaleString()} ฿)</span>
                <span style="color: #ef4444;">● รอชำระ: ${counts.unpaid || 0} ห้อง (${Number(amounts.unpaid || 0).toLocaleString()} ฿)</span>
            `;
        }
    },

    renderRepairsChart(repairs) {
        const ctx = document.getElementById('chart-repairs');
        if (!ctx) return;
        if (this.charts.repairs) this.charts.repairs.destroy();

        const dataVals = [repairs.pending || 0, repairs.in_progress || 0, repairs.done || 0];

        this.charts.repairs = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: ['รอดำเนินการ', 'กำลังซ่อม', 'ซ่อมเสร็จแล้ว'],
                datasets: [
                    {
                        data: dataVals.some((v) => v > 0) ? dataVals : [1],
                        backgroundColor: dataVals.some((v) => v > 0)
                            ? ['#f59e0b', '#3b82f6', '#10b981']
                            : ['#e2e8f0'],
                        borderWidth: 2,
                        borderColor: '#ffffff',
                    },
                ],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                cutout: '72%',
            },
        });

        const leg = document.getElementById('repairs-legend');
        if (leg) {
            leg.innerHTML = `
                <span style="color: #f59e0b;">● รอดำเนินการ: ${repairs.pending || 0}</span>
                <span style="color: #3b82f6;">● กำลังซ่อม: ${repairs.in_progress || 0}</span>
                <span style="color: #10b981;">● ซ่อมเสร็จ: ${repairs.done || 0}</span>
            `;
        }
    },

    renderUtilityChart(history = []) {
        const ctx = document.getElementById('chart-utilities');
        if (!ctx) return;
        if (this.charts.utilities) this.charts.utilities.destroy();

        const labels = history.map((h) => h.month);
        const elecData = history.map((h) => h.electric_units || 0);
        const waterData = history.map((h) => h.water_units || 0);

        this.charts.utilities = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels.length > 0 ? labels : ['ปัจจุบัน'],
                datasets: [
                    {
                        label: 'กระแสไฟฟ้า (หน่วย)',
                        data: elecData.length > 0 ? elecData : [0],
                        backgroundColor: '#3b82f6',
                        borderRadius: 6,
                    },
                    {
                        label: 'น้ำประปา (หน่วย)',
                        data: waterData.length > 0 ? waterData : [0],
                        backgroundColor: '#06b6d4',
                        borderRadius: 6,
                    },
                ],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: { beginAtZero: true, grid: { color: '#f1f5f9' } },
                    x: { grid: { display: false } },
                },
            },
        });
    },

    // -------------------------------------------------------------
    // Rooms & Amenities Management
    // -------------------------------------------------------------
    async loadRooms() {
        if (!this.currentDorm) return;

        try {
            const [roomsData, dormDetails] = await Promise.all([
                this.api(`/api/dormitories/${this.currentDorm.dorm_id}/rooms`),
                this.api(`/api/dormitories/${this.currentDorm.dorm_id}`),
            ]);

            this.rooms = roomsData.rooms || [];
            const dorm = dormDetails.dormitory;
            this.roomTypes = dorm.room_types || [];

            // Update badge count
            const countBadge = document.getElementById('rooms-count-badge');
            if (countBadge) countBadge.innerText = this.rooms.length;

            // Update Rates Banner
            const banner = document.getElementById('dorm-rates-banner');
            if (banner) {
                const elRate = dorm.charge_rates.find((c) => c.charge_code === 'electric') || { amount: 8 };
                const wtRate = dorm.charge_rates.find((c) => c.charge_code === 'water_metered') || {
                    amount: 20,
                };
                const cfRate = dorm.charge_rates.find((c) => c.charge_code === 'common_fee') || { amount: 0 };

                banner.innerHTML = `
                    <span style="font-size: 13px; font-weight: 700; color: var(--text-main);">อัตราส่วนกลางปัจจุบัน:</span>
                    <span class="rate-chip"><span class="material-symbols-outlined" style="color: #f59e0b; font-size: 16px;">bolt</span> ค่าไฟ ${elRate.amount} ฿/หน่วย</span>
                    <span class="rate-chip"><span class="material-symbols-outlined" style="color: #06b6d4; font-size: 16px;">water_drop</span> ค่าน้ำ ${wtRate.amount} ฿/หน่วย</span>
                    <span class="rate-chip"><span class="material-symbols-outlined" style="color: var(--primary); font-size: 16px;">cleaning_services</span> ค่าส่วนกลาง ${cfRate.amount} ฿/ด.</span>
                `;
            }

            // Populate floor filter dropdown
            const floorSelect = document.getElementById('room-floor-filter');
            if (floorSelect) {
                const floors = [...new Set(this.rooms.map((r) => r.floor))].sort((a, b) => a - b);
                let optHtml = '<option value="all">ทุกชั้น</option>';
                floors.forEach((f) => {
                    optHtml += `<option value="${f}">ชั้น ${f}</option>`;
                });
                floorSelect.innerHTML = optHtml;
            }

            this.filterRooms();
        } catch (err) {
            console.error('Load rooms error:', err);
        }
    },

    filterRooms(resetPage = true) {
        const floorVal = document.getElementById('room-floor-filter').value;
        const statusVal = document.getElementById('room-status-filter').value;

        let filtered = this.rooms;
        if (floorVal !== 'all') filtered = filtered.filter((r) => r.floor === parseInt(floorVal));
        if (statusVal !== 'all') filtered = filtered.filter((r) => r.status === statusVal);

        const tbody = document.getElementById('rooms-tbody');
        if (!tbody) return;

        const pageSize = Number(document.getElementById('room-page-size')?.value || 10);
        const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
        this.roomPage = Math.min(pages, Math.max(1, resetPage ? 1 : this.roomPage || 1));
        const start = (this.roomPage - 1) * pageSize;
        const summary = document.getElementById('room-page-summary');
        if (summary)
            summary.textContent = filtered.length
                ? 'แสดง ' +
                  (start + 1) +
                  '–' +
                  Math.min(start + pageSize, filtered.length) +
                  ' จาก ' +
                  filtered.length +
                  ' รายการ'
                : 'ไม่พบรายการ';
        const pageNumber = document.getElementById('room-page-number');
        if (pageNumber) pageNumber.textContent = 'หน้า ' + this.roomPage + ' / ' + pages;
        const prev = document.getElementById('room-page-prev'),
            next = document.getElementById('room-page-next');
        if (prev) prev.disabled = this.roomPage === 1;
        if (next) next.disabled = this.roomPage === pages;
        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 30px; color: var(--text-muted);">ไม่พบข้อมูลห้องพักตามเงื่อนไข</td></tr>`;
            return;
        }

        let html = '';
        filtered.slice(start, start + pageSize).forEach((r) => {
            const isVacant = r.status === 'vacant';
            const statusBadge = isVacant
                ? '<span class="badge badge-success">ห้องว่าง</span>'
                : r.status === 'occupied'
                  ? '<span class="badge badge-primary">มีผู้เช่า</span>'
                  : '<span class="badge badge-warning">ปิดปรับปรุง</span>';

            const eqTags = (r.equipment || [])
                .map((e) => `<span class="tag-chip" style="font-size: 11px;">${e.name}</span>`)
                .join(' ');

            html += `
                <tr>
                    <td style="font-weight: 700; color: var(--primary); font-size: 16px;">${r.room_number}</td>
                    <td>ชั้น ${r.floor}</td>
                    <td>${r.room_type_name || 'ห้องมาตรฐาน'}</td>
                    <td style="font-weight: 600;">${Number(r.room_rate || 0).toLocaleString()} ฿</td>
                    <td style="max-width: 250px;">${eqTags || '-'}</td>
                    <td>${statusBadge}</td>
                    <td>${r.tenant_name ? `<b>${r.tenant_name}</b><br><span style="font-size: 12px; color: var(--text-muted);">${r.tenant_phone || ''}</span>` : '<span style="color: var(--text-muted);">-</span>'}</td>
                    <td style="text-align: right;">
                        <button class="btn btn-sm btn-outline" onclick="App.openEditRoomModal(${r.room_id})">
                            <span class="material-symbols-outlined" style="font-size: 16px;">edit</span>
                        </button>
                        ${
                            isVacant
                                ? `
                        <button class="btn btn-sm btn-outline" style="color: var(--danger); margin-left: 4px;" onclick="App.deleteRoom(${r.room_id}, '${r.room_number}')">
                            <span class="material-symbols-outlined" style="font-size: 16px;">delete</span>
                        </button>`
                                : ''
                        }
                    </td>
                </tr>
            `;
        });

        tbody.innerHTML = html;
    },

    // Single Room Modal
    openSingleRoomModal() {
        this.populateRoomTypesDropdown('single-room-type');
        this.populateAmenitiesCheckboxes('single-amenities-checkboxes');
        document.getElementById('single-room-number').value = '';
        document.getElementById('single-room-floor').value = '1';
        this.openModal('modal-single-room');
    },

    async submitSingleRoom() {
        const room_number = document.getElementById('single-room-number').value.trim();
        const floor = document.getElementById('single-room-floor').value;
        const room_type_id = document.getElementById('single-room-type').value;
        const initial_electric_meter = document.getElementById('single-room-electric').value;
        const initial_water_meter = document.getElementById('single-room-water').value;

        const equipment = this.collectEquipment('single-amenities-checkboxes');

        try {
            await this.api(`/api/dormitories/${this.currentDorm.dorm_id}/rooms/single`, {
                method: 'POST',
                body: JSON.stringify({
                    room_number,
                    floor,
                    room_type_id,
                    initial_electric_meter,
                    initial_water_meter,
                    equipment,
                }),
            });

            this.showToast(`สร้างห้อง ${room_number} สำเร็จ`, 'success');
            this.closeModal('modal-single-room');
            this.loadRooms();
        } catch (err) {}
    },

    // Batch Room Modal
    openBatchRoomModal() {
        this.populateRoomTypesDropdown('batch-room-type');
        this.populateAmenitiesCheckboxes('batch-amenities-checkboxes');
        this.openModal('modal-batch-rooms');
    },

    async submitBatchRooms() {
        const floor = document.getElementById('batch-floor').value;
        const count = document.getElementById('batch-count').value;
        const start_number = document.getElementById('batch-start-num').value;
        const room_type_id = document.getElementById('batch-room-type').value;
        const initial_electric_meter = 0;
        const initial_water_meter = 0;

        const equipment = this.collectEquipment('batch-amenities-checkboxes');

        try {
            const res = await this.api(`/api/dormitories/${this.currentDorm.dorm_id}/rooms/batch`, {
                method: 'POST',
                body: JSON.stringify({
                    floor,
                    count,
                    start_number,
                    room_type_id,
                    initial_electric_meter,
                    initial_water_meter,
                    equipment,
                }),
            });

            this.showToast(res.message, 'success');
            this.closeModal('modal-batch-rooms');
            this.loadRooms();
        } catch (err) {}
    },

    // Edit Room Modal
    openEditRoomModal(roomId) {
        const r = this.rooms.find((rm) => rm.room_id === roomId);
        if (!r) return;

        document.getElementById('edit-room-id').value = r.room_id;
        document.getElementById('edit-room-number').value = r.room_number;
        document.getElementById('edit-room-floor').value = r.floor;
        this.populateRoomTypesDropdown('edit-room-type', r.room_type_id);
        document.getElementById('edit-room-status').value = r.status;
        document.getElementById('edit-initial-water').value = r.initial_water_value || 0;
        document.getElementById('edit-initial-electric').value = r.initial_electric_value || 0;

        const currentEq = (r.equipment || []).map((e) => e.name);
        this.populateAmenitiesCheckboxes('edit-amenities-checkboxes', currentEq);

        this.openModal('modal-edit-room');
    },

    async submitEditRoom() {
        const roomId = document.getElementById('edit-room-id').value;
        const room_number = document.getElementById('edit-room-number').value.trim();
        const floor = document.getElementById('edit-room-floor').value;
        const room_type_id = document.getElementById('edit-room-type').value;
        const status = document.getElementById('edit-room-status').value;

        const equipment = this.collectEquipment('edit-amenities-checkboxes');

        try {
            await this.api(`/api/rooms/${roomId}`, {
                method: 'PUT',
                body: JSON.stringify({
                    room_number,
                    floor,
                    room_type_id,
                    status,
                    equipment,
                    ...this.changedInitialReadings(roomId),
                }),
            });

            this.showToast('แก้ไขข้อมูลห้องพักสำเร็จ', 'success');
            this.closeModal('modal-edit-room');
            this.loadRooms();
        } catch (err) {}
    },

    async deleteRoom(roomId, roomNo) {
        if (!(await DormUI.confirm(`คุณต้องการลบห้อง ${roomNo} ใช่หรือไม่?`))) return;
        try {
            await this.api(`/api/rooms/${roomId}`, { method: 'DELETE' });
            this.showToast(`ลบห้อง ${roomNo} สำเร็จ`, 'success');
            this.loadRooms();
        } catch (err) {}
    },

    // Room Types & Price History Modal
    async openRoomTypesModal() {
        this.openModal('modal-room-types');
        this.renderRoomTypesTable();
    },

    renderRoomTypesTable() {
        const tbody = document.getElementById('room-types-tbody');
        if (!tbody) return;

        let html = '';
        this.roomTypes.forEach((rt) => {
            html += `
                <tr>
                    <td style="font-weight: 700; color: var(--text-main);">${rt.type_name}</td>
                    <td style="font-weight: 700; color: var(--primary);">${Number(rt.room_rate || 0).toLocaleString()} ฿/ด.</td>
                    <td style="color: var(--text-muted);">${rt.effective_from ? DormDates.label(rt.effective_from) : '-'}</td>
                    <td style="text-align: right;">
                        <button class="btn btn-sm btn-primary" onclick="App.openChangePriceModal(${rt.room_type_id}, '${rt.type_name}', ${rt.room_rate})">
                            <span class="material-symbols-outlined" style="font-size: 16px;">price_change</span> ปรับราคา
                        </button>
                        <button class="btn btn-sm btn-outline" onclick="App.viewPriceHistory(${rt.room_type_id})">
                            <span class="material-symbols-outlined" style="font-size: 16px;">history</span> ประวัติ
                        </button>
                    </td>
                </tr>
            `;
        });
        tbody.innerHTML = html;
    },

    showAddRoomTypeRow() {
        const box = document.getElementById('add-room-type-box');
        if (box) {
            box.style.display = 'block';
            document.getElementById('new-rt-name').focus();
        }
    },

    async submitNewRoomType() {
        const type_name = document.getElementById('new-rt-name').value.trim();
        const room_rate = document.getElementById('new-rt-price').value;

        if (!type_name || !room_rate) {
            this.showToast('กรุณากรอกชื่อและราคาห้องพัก', 'warning');
            return;
        }

        try {
            await this.api(`/api/dormitories/${this.currentDorm.dorm_id}/room-types`, {
                method: 'POST',
                body: JSON.stringify({ type_name, room_rate }),
            });

            this.showToast('เพิ่มประเภทห้องพักสำเร็จ', 'success');
            document.getElementById('add-room-type-box').style.display = 'none';
            document.getElementById('new-rt-name').value = '';
            await this.loadRooms();
            this.renderRoomTypesTable();
        } catch (err) {}
    },

    openChangePriceModal(rtId, rtName, currentPrice) {
        document.getElementById('change-price-rt-id').value = rtId;
        document.getElementById('change-price-rt-name').innerText =
            `ประเภทห้อง: ${rtName} (ราคาปัจจุบัน: ${Number(currentPrice).toLocaleString()} ฿)`;
        document.getElementById('change-price-new-val').value = currentPrice;
        this.openModal('modal-change-price');
    },

    async submitChangePrice() {
        const rtId = document.getElementById('change-price-rt-id').value;
        const price = document.getElementById('change-price-new-val').value;
        const effective_from = document.getElementById('change-price-effective-month').value;

        try {
            await this.api(`/api/room-types/${rtId}/price-history`, {
                method: 'POST',
                body: JSON.stringify({ price, effective_from }),
            });

            this.showToast('บันทึกประวัติราคาใหม่เรียบร้อยแล้ว', 'success');
            this.closeModal('modal-change-price');
            await this.loadRooms();
            this.renderRoomTypesTable();
        } catch (err) {}
    },

    async viewPriceHistory(rtId) {
        try {
            const data = await this.api(`/api/room-types/${rtId}/price-history`);
            const tbody = document.getElementById('price-history-tbody');

            let html = '';
            (data.history || []).forEach((h) => {
                html += `
                    <tr>
                        <td style="font-weight: 700; color: var(--primary);">${Number(h.price).toLocaleString()} ฿</td>
                        <td>${h.effective_from ? DormDates.label(h.effective_from) : '-'}</td>
                        <td>${h.created_by || 'เจ้าของหอพัก'}</td>
                        <td style="color: var(--text-muted);">${new Date(h.created_at).toLocaleDateString('th-TH')}</td>
                    </tr>
                `;
            });

            tbody.innerHTML =
                html || '<tr><td colspan="4" style="text-align: center;">ไม่มีประวัติการปรับราคา</td></tr>';
            this.openModal('modal-price-history-logs');
        } catch (err) {}
    },

    // Common Rates Modal
    openCommonRatesModal() {
        this.openModal('modal-common-rates');
    },

    async submitCommonRates() {
        const electric_rate = document.getElementById('edit-rate-electric').value;
        const water_rate = document.getElementById('edit-rate-water').value;
        const common_fee = document.getElementById('edit-rate-common').value;
        const effective_from = document.getElementById('edit-rate-effective-month').value;

        try {
            await this.api(`/api/dormitories/${this.currentDorm.dorm_id}/common-rates`, {
                method: 'PUT',
                body: JSON.stringify({ electric_rate, water_rate, common_fee, effective_from }),
            });

            this.showToast('บันทึกอัตราส่วนกลางเรียบร้อยแล้ว', 'success');
            this.closeModal('modal-common-rates');
            this.loadRooms();
        } catch (err) {}
    },

    populateRoomTypesDropdown(elementId, selectedId = null) {
        const select = document.getElementById(elementId);
        if (!select) return;
        let html = '';
        this.roomTypes.forEach((rt) => {
            const isSel = selectedId && selectedId === rt.room_type_id ? 'selected' : '';
            html += `<option value="${rt.room_type_id}" ${isSel}>${rt.type_name} (${Number(rt.room_rate).toLocaleString()} ฿/ด.)</option>`;
        });
        select.innerHTML = html;
    },

    populateAmenitiesCheckboxes(containerId) {
        document.getElementById(containerId).replaceChildren();
    },

    // -------------------------------------------------------------
    // Tenants & Registration Review
    // -------------------------------------------------------------
    switchTenantTab(tab) {
        const tabActive = document.getElementById('tab-active-tenants');
        const tabPending = document.getElementById('tab-pending-tenants');
        const contentActive = document.getElementById('content-active-tenants');
        const contentPending = document.getElementById('content-pending-tenants');

        if (tab === 'active') {
            tabActive.classList.add('active');
            tabPending.classList.remove('active');
            contentActive.style.display = 'block';
            contentPending.style.display = 'none';
        } else {
            tabActive.classList.remove('active');
            tabPending.classList.add('active');
            contentActive.style.display = 'none';
            contentPending.style.display = 'block';
        }
    },

    async loadTenants() {
        if (!this.currentDorm) return;

        try {
            const [tenantsData, regData] = await Promise.all([
                this.currentDorm.access_role === 'owner' || this.currentDorm.permissions?.can_manage_tenancies
                    ? this.api(`/api/dormitories/${this.currentDorm.dorm_id}/tenants`)
                    : Promise.resolve({ tenants: [] }),
                this.currentDorm.access_role === 'owner' ||
                this.currentDorm.permissions?.can_review_registrations
                    ? this.api(`/api/dormitories/${this.currentDorm.dorm_id}/registrations`)
                    : Promise.resolve({ registrations: [] }),
            ]);

            this.tenants = tenantsData.tenants || [];
            this.registrations = regData.registrations || [];

            // Update badge counters
            document.getElementById('count-active-tenants').innerText = this.tenants.length;
            document.getElementById('count-pending-tenants').innerText = this.registrations.length;

            const sidebarBadge = document.getElementById('pending-reg-badge');
            if (sidebarBadge) {
                sidebarBadge.innerText = this.registrations.length;
                sidebarBadge.style.display = this.registrations.length > 0 ? 'inline-block' : 'none';
            }

            // Render Active Tenants
            const tBody = document.getElementById('tenants-tbody');
            if (this.tenants.length === 0) {
                tBody.innerHTML = `<tr><td colspan="9" style="text-align: center; padding: 30px; color: var(--text-muted);">ยังไม่มีผู้เช่าเข้าพักในหอพักนี้</td></tr>`;
            } else {
                let html = '';
                this.tenants.forEach((t) => {
                    const docLinks = (t.documents || [])
                        .map(
                            (d) =>
                                `<a href="${d.storage_key}" target="_blank" class="tag-chip" style="font-size: 11px; text-decoration: none;">📄 ${d.name}</a>`,
                        )
                        .join(' ');
                    html += `
                        <tr>
                            <td style="font-weight: 700; color: var(--primary); font-size: 16px;">${(rNum = t.room_number)}</td>
                            <td>ชั้น ${t.floor}</td>
                            <td style="font-weight: 600;">${t.full_name}</td>
                            <td>${t.phone}</td>
                            <td style="color: var(--text-muted);">${new Date(t.started_at).toLocaleDateString('th-TH')}</td>
                            <td style="font-weight: 700;">${Number(t.rent_amount || 0).toLocaleString()} ฿</td>
                            <td>🚗 ${t.car_count || 0} / 🏍️ ${t.motorcycle_count || 0}</td>
                            <td>${docLinks || '-'}</td>
                            <td style="text-align: right;">
                                <button class="btn btn-sm btn-outline" style="color: var(--danger);" onclick="App.checkoutTenant(${t.tenancy_id}, '${t.room_number}', '${t.full_name}')">
                                    <span class="material-symbols-outlined" style="font-size: 16px;">logout</span> แจ้งย้ายออก
                                </button>
                            </td>
                        </tr>
                    `;
                });
                tBody.innerHTML = html;
            }

            // Render Pending Registrations
            const rBody = document.getElementById('registrations-tbody');
            if (this.registrations.length === 0) {
                rBody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 30px; color: var(--text-muted);">ไม่มีคำขอลงทะเบียนที่รอการตรวจสอบ</td></tr>`;
            } else {
                let rHtml = '';
                this.registrations.forEach((reg) => {
                    const docThumbnails = (reg.documents || [])
                        .map(
                            (d) => `
                        <div style="display: inline-block; margin-right: 6px; cursor: pointer;" onclick="App.viewDocPreview('${d.storage_key}', '${d.name}')">
                            <span class="tag-chip" style="font-size: 12px; background: #e0f2fe; color: #0284c7;">
                                <span class="material-symbols-outlined" style="font-size: 14px;">description</span> ${d.name}
                            </span>
                        </div>
                    `,
                        )
                        .join('');

                    rHtml += `
                        <tr>
                            <td style="font-weight: 700; color: var(--primary); font-size: 16px;">${reg.room_number}</td>
                            <td>ชั้น ${reg.floor}</td>
                            <td style="font-weight: 600;">${reg.full_name}</td>
                            <td>${reg.phone}</td>
                            <td>🚗 ${reg.car_count || 0} / 🏍️ ${reg.motorcycle_count || 0}</td>
                            <td>${docThumbnails || '<span style="color: var(--text-muted);">ไม่มีเอกสาร</span>'}</td>
                            <td style="color: var(--text-muted); font-size: 13px;">${new Date(reg.created_at).toLocaleDateString('th-TH')}</td>
                            <td style="text-align: right;">
                                <button class="btn btn-sm btn-primary" onclick="App.openReviewDocModal(${reg.registration_id})">
                                    <span class="material-symbols-outlined" style="font-size: 16px;">visibility</span> ตรวจสอบเอกสาร
                                </button>
                            </td>
                        </tr>
                    `;
                });
                rBody.innerHTML = rHtml;
            }
        } catch (err) {
            console.error('Load tenants error:', err);
        }
    },

    openReviewDocModal(regId) {
        const reg = this.registrations.find((r) => r.registration_id === regId);
        if (!reg) return;

        document.getElementById('review-reg-id').value = regId;
        const area = document.getElementById('review-doc-preview-area');

        let html = `<div style="text-align: left; margin-bottom: 14px; font-size: 14px;">
            <b>ผู้ยื่นคำขอ:</b> ${reg.full_name} (โทร. ${reg.phone}) | <b>ห้องที่ขอพัก:</b> ห้อง ${reg.room_number} (ชั้น ${reg.floor})
        </div>`;

        if (reg.documents && reg.documents.length > 0) {
            html += `<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px;">`;
            reg.documents.forEach((d) => {
                html += `
                    <div style="border: 1px solid var(--border-color); border-radius: 8px; padding: 10px; background: white;">
                        <div style="font-weight: 700; font-size: 13px; margin-bottom: 6px;">${d.name}</div>
                        <a href="${d.storage_key}" target="_blank">
                            <img src="${d.storage_key}" alt="${d.name}" style="max-width: 100%; height: 180px; object-fit: contain; border-radius: 6px; background: #f8fafc;">
                        </a>
                    </div>
                `;
            });
            html += `</div>`;
        } else {
            html += `<div style="color: var(--text-muted); padding: 20px;">ผู้เช่าไม่ได้แนบเอกสารมากับคำขอ</div>`;
        }

        area.innerHTML = html;
        document.getElementById('review-reject-reason').value = '';
        this.openModal('modal-review-doc');
    },

    async submitApproveRegistration() {
        const regId = document.getElementById('review-reg-id').value;
        try {
            await this.api(`/api/registrations/${regId}/approve`, { method: 'POST' });
            this.showToast('อนุมัติการลงทะเบียนและย้ายผู้เช่าเข้าห้องพักสำเร็จ!', 'success');
            this.closeModal('modal-review-doc');
            this.loadTenants();
            this.loadRooms();
        } catch (err) {}
    },

    async submitRejectRegistration() {
        const regId = document.getElementById('review-reg-id').value;
        const reason = document.getElementById('review-reject-reason').value.trim();

        if (!reason) {
            this.showToast('กรุณาระบุเหตุผลการตีกลับเอกสาร', 'warning');
            return;
        }

        try {
            await this.api(`/api/registrations/${regId}/reject`, {
                method: 'POST',
                body: JSON.stringify({ reason }),
            });

            this.showToast('ตีกลับเอกสารและส่งเหตุผลไปยังผู้เช่าเรียบร้อยแล้ว', 'info');
            this.closeModal('modal-review-doc');
            this.loadTenants();
        } catch (err) {}
    },

    async checkoutTenant(tenancyId, roomNo, tenantName) {
        if (!(await DormUI.confirm(`ยืนยันการแจ้งย้ายออกสำหรับ ${tenantName} (ห้อง ${roomNo}) ใช่หรือไม่?`)))
            return;
        try {
            await this.api(`/api/tenancies/${tenancyId}/checkout`, { method: 'POST' });
            this.showToast(`บันทึกการย้ายออกห้อง ${roomNo} สำเร็จ`, 'success');
            this.loadTenants();
            this.loadRooms();
        } catch (err) {}
    },

    copyLiffLink() {
        const baseUrl = window.location.origin;
        const link = `${baseUrl}/liff-app.html?dorm_id=${this.currentDorm.dorm_id}`;
        navigator.clipboard.writeText(link).then(() => {
            this.showToast('คัดลอกลิงก์ LIFF ลงทะเบียนผู้เช่าแล้ว!', 'success');
        });
    },

    // -------------------------------------------------------------
    // Meter Recording View (Split Screen with Tab Navigation)
    // -------------------------------------------------------------
    currentMeterType: 'electric',

    switchMeterType(type) {
        this.currentMeterType = type;
        const btnElec = document.getElementById('btn-meter-electric');
        const btnWater = document.getElementById('btn-meter-water');

        if (type === 'electric') {
            btnElec.className = 'btn btn-sm btn-primary';
            btnWater.className = 'btn btn-sm btn-outline';
        } else {
            btnElec.className = 'btn btn-sm btn-outline';
            btnWater.className = 'btn btn-sm btn-primary';
        }
        this.loadMeters();
    },

    async loadMeters() {
        if (!this.currentDorm) return;

        this.currentMeterPhotoBase64 = null;
        this.showMeterRoom(null);
        const meterRequest = (this.meterRequest = (this.meterRequest || 0) + 1);
        const cycle = document.getElementById('meter-cycle-input').value;
        const floor = document.getElementById('meter-floor-select').value;
        const bMonth = cycle ? cycle + '-01' : null;

        try {
            // Populate floor dropdown if empty
            const floorSelect = document.getElementById('meter-floor-select');
            if (floorSelect && floorSelect.options.length <= 1) {
                const floors = [...new Set(this.rooms.map((r) => r.floor))].sort((a, b) => a - b);
                let optHtml = '<option value="all">ทุกชั้น</option>';
                floors.forEach((f) => {
                    optHtml += `<option value="${f}">ชั้น ${f}</option>`;
                });
                floorSelect.innerHTML = optHtml;
            }

            const data = await this.api(
                `/api/dormitories/${this.currentDorm.dorm_id}/meters?billing_month=${bMonth || ''}&utility_type=${this.currentMeterType}&floor=${floor}`,
            );
            if (meterRequest !== this.meterRequest) return;
            this.meters = data.meters || [];
            this.meterPermissions = data.permissions || [];
            if (floorSelect.options.length <= 1) {
                for (const floor of [...new Set(this.meters.map((m) => m.floor))].sort((a, b) => a - b)) {
                    const option = document.createElement('option');
                    option.value = floor;
                    option.textContent = 'ชั้น ' + floor;
                    floorSelect.append(option);
                }
            }
            this.updateMeterControls();

            // Display preview photo if present
            const firstWithPhoto = this.meters.find((m) => m.photo_url);
            const previewImg = document.getElementById('meter-photo-preview-img');
            const previewWrap = document.getElementById('meter-photo-preview-wrap');
            if (firstWithPhoto && firstWithPhoto.photo_url) {
                previewImg.src = firstWithPhoto.photo_url;
                previewImg.style.display = 'block';
                previewWrap.style.display = 'none';
            } else {
                previewImg.style.display = 'none';
                previewWrap.style.display = 'block';
            }

            // Render table
            const tbody = document.getElementById('meters-tbody');
            if (this.meters.length === 0) {
                tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 30px; color: var(--text-muted);">ไม่พบข้อมูลห้องพักในชั้นนี้</td></tr>`;
                return;
            }

            let html = '';
            this.meters.forEach((m, idx) => {
                const prev = m.previous_value !== undefined ? m.previous_value : 0;
                const curr = m.current_value !== null && m.current_value !== undefined ? m.current_value : '';
                const units =
                    m.consumption_units !== null && m.consumption_units !== undefined
                        ? m.consumption_units
                        : curr
                          ? curr - prev
                          : 0;

                html += `
                    <tr>
                        <td style="font-weight: 700; color: var(--primary); font-size: 15px;">${m.room_number}</td>
                        <td>ชั้น ${m.floor}</td>
                        <td>${m.tenant_name ? m.tenant_name : '<span style="color: var(--text-muted);">ห้องว่าง</span>'}</td>
                        <td style="font-weight: 600; color: #475569;" id="prev-val-${m.room_id}">${prev}</td>
                        <td>
                            <input type="number" step="1" 
                                class="form-control meter-input" 
                                data-room-id="${m.room_id}" 
                                data-room-number="${m.room_number}" 
                                data-prev="${prev}" 
                                value="${curr}" 
                                tabindex="${idx + 1}"
                                oninput="App.calcMeterUnits(this, ${m.room_id})"
                                style="font-weight: 700; font-size: 15px; color: var(--primary);">
                        </td>
                        <td style="font-weight: 700; font-size: 15px; color: #0284c7;" id="units-val-${m.room_id}">
                            ${units}
                        </td>
                        <td>
                            ${m.reading_status === 'confirmed' ? '<span class="badge badge-success">ยืนยันแล้ว</span>' : m.reading_status === 'needs_correction' ? '<span class="badge badge-danger">ต้องแก้ไข</span>' : m.submitted_by_tenant_id ? '<span class="badge badge-warning">ผู้เช่าส่ง รอตรวจ</span>' : '<span class="badge badge-outline">รอกรอก</span>'}
                        </td>
                    </tr>
                `;
            });
            tbody.innerHTML = html;
            this.bindMeterSelection();
        } catch (err) {
            console.error('Load meters error:', err);
        }
    },

    calcMeterUnits(input, roomId) {
        const prev = parseFloat(input.getAttribute('data-prev') || 0);
        const curr = parseFloat(input.value);
        const unitsEl = document.getElementById(`units-val-${roomId}`);
        if (!isNaN(curr)) {
            const units = curr - prev;
            unitsEl.innerText = units >= 0 ? units : 'ข้อผิดพลาด';
            unitsEl.style.color = units >= 0 ? '#0284c7' : 'red';
        } else {
            unitsEl.innerText = '0';
        }
    },

    handleMeterPhotoUpload(event) {
        const file = event.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (e) => {
            this.currentMeterPhotoBase64 = e.target.result;
            const previewImg = document.getElementById('meter-photo-preview-img');
            const previewWrap = document.getElementById('meter-photo-preview-wrap');
            previewImg.src = e.target.result;
            previewImg.style.display = 'block';
            previewWrap.style.display = 'none';
        };
        reader.readAsDataURL(file);
    },

    async saveAllMeters() {
        if (this.savingMeters) return;
        const cycle = document.getElementById('meter-cycle-input').value;
        const floor = document.getElementById('meter-floor-select').value;
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(cycle)) {
            this.showToast('กรุณาเลือกรอบเดือนที่ต้องการบันทึก', 'warning');
            return;
        }
        const bMonth = cycle + '-01';
        const reviews = [],
            manual = [];
        let invalid = false,
            filled = 0;
        document.querySelectorAll('.meter-input').forEach((inp) => {
            const value = inp.value.trim();
            if (value === '') return;
            filled++;
            const roomId = Number(inp.getAttribute('data-room-id'));
            const roomNumber = inp.getAttribute('data-room-number');
            const previous = Number(inp.getAttribute('data-prev'));
            const current = Number(value);
            if (!Number.isFinite(current) || !Number.isFinite(previous) || current < previous) {
                this.showToast(
                    'ห้อง ' + roomNumber + ': เลขมิเตอร์ต้องเป็นตัวเลขและไม่น้อยกว่าครั้งก่อน',
                    'error',
                );
                invalid = true;
                return;
            }
            const existing = this.meters.find((m) => Number(m.room_id) === roomId);
            // Confirmed values need no write, including readings already used in a bill.
            if (existing?.reading_status === 'confirmed' && Number(existing.current_value) === current)
                return;
            if (existing?.submitted_by_tenant_id && existing.reading_id && existing.photo_url) {
                reviews.push({
                    reading_id: existing.reading_id,
                    room_number: roomNumber,
                    current_value: current,
                });
            } else {
                manual.push({
                    room_id: roomId,
                    room_number: roomNumber,
                    previous_value: previous,
                    current_value: current,
                });
            }
        });
        if (invalid) return;
        if (!filled) {
            this.showToast('กรุณากรอกตัวเลขมิเตอร์อย่างน้อย 1 ห้อง', 'warning');
            return;
        }
        if (!reviews.length && !manual.length) {
            this.showToast('รายการที่แสดงยืนยันแล้ว และไม่มีตัวเลขเปลี่ยนแปลง', 'info');
            return;
        }
        if (manual.length && !this.currentMeterPhotoBase64) {
            this.showToast(
                'กรุณาแนบรูปมิเตอร์สำหรับห้องที่เจ้าหน้าที่บันทึกเอง ส่วนรายการผู้เช่าส่งใช้รูปเดิมได้',
                'warning',
            );
            return;
        }
        if (manual.length && (floor === 'all' || !Number.isInteger(Number(floor)))) {
            this.showToast('กรุณาเลือกชั้นให้ตรงกับรูป ก่อนบันทึกมิเตอร์ที่เจ้าหน้าที่กรอกเอง', 'warning');
            return;
        }

        this.savingMeters = true;
        let saved = 0;
        const errors = [];
        try {
            if (manual.length) {
                try {
                    await this.api('/api/dormitories/' + this.currentDorm.dorm_id + '/meters', {
                        method: 'POST',
                        quietError: true,
                        body: JSON.stringify({
                            billing_month: bMonth,
                            utility_type: this.currentMeterType,
                            floor: Number(floor),
                            photo_base64: this.currentMeterPhotoBase64,
                            readings: manual,
                        }),
                    });
                    saved += manual.length;
                } catch (err) {
                    errors.push(err.message);
                }
            }
            for (const reading of reviews) {
                try {
                    await this.api('/api/meters/' + reading.reading_id + '/review', {
                        method: 'PUT',
                        quietError: true,
                        body: JSON.stringify({ current_value: reading.current_value, status: 'confirmed' }),
                    });
                    saved++;
                } catch (err) {
                    errors.push('ห้อง ' + reading.room_number + ': ' + err.message);
                }
            }
            if (errors.length) {
                this.showToast((saved ? 'บันทึกแล้ว ' + saved + ' ห้อง; ' : '') + errors.join('; '), 'error');
                return;
            }
            this.showToast('บันทึกและยืนยันมิเตอร์สำเร็จ ' + saved + ' ห้อง', 'success');
            this.currentMeterPhotoBase64 = null;
            const fileInput = document.getElementById('meter-photo-file-input');
            if (fileInput) fileInput.value = '';
            await this.loadMeters();
        } finally {
            this.savingMeters = false;
        }
    },

    // -------------------------------------------------------------
    // Invoices & Billing View
    // -------------------------------------------------------------
    async loadInvoices() {
        if (!this.currentDorm) return;
        this.loadInvoiceSchedule().catch((e) => this.showToast(e.message, 'error'));

        const cycle = document.getElementById('invoice-cycle-input').value;
        const bMonth = cycle ? cycle + '-01' : null;

        try {
            const data = await this.api(
                `/api/dormitories/${this.currentDorm.dorm_id}/invoices?billing_month=${bMonth || ''}`,
            );
            this.invoices = data.invoices || [];

            const tbody = document.getElementById('invoices-tbody');
            if (this.invoices.length === 0) {
                tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 30px; color: var(--text-muted);">ยังไม่มีใบแจ้งหนี้ในรอบเดือนนี้ กดปุ่ม "คำนวณและออกบิลประจำเดือน" ด้านบน</td></tr>`;
                return;
            }

            let html = '';
            this.invoices.forEach((inv) => {
                let statusBadge = '<span class="badge badge-danger">รอชำระ</span>';
                if (inv.payment_status === 'paid')
                    statusBadge = '<span class="badge badge-success">ชำระแล้ว</span>';
                if (inv.payment_status === 'pending_verify')
                    statusBadge = '<span class="badge badge-warning">รอตรวจสอบสลิป</span>';

                html += `
                    <tr>
                        <td style="font-weight: 700; color: var(--primary); font-size: 16px;">${inv.room_number}</td>
                        <td style="font-weight: 600;">${inv.tenant_name}</td>
                        <td>${inv.billing_month ? inv.billing_month.substring(0, 7) : '-'}</td>
                        <td style="font-weight: 700; font-size: 16px; color: #1e3a8a;">${Number(inv.base_amount).toLocaleString()} ฿</td>
                        <td>${statusBadge}</td>
                        <td style="color: #dc2626;">${new Date(inv.due_date).toLocaleDateString('th-TH')}</td>
                        <td style="text-align: right;">
                            <button class="btn btn-sm btn-primary" onclick="App.viewInvoiceModal(${inv.bill_id})">
                                <span class="material-symbols-outlined" style="font-size: 16px;">visibility</span> ดูบิล & ส่ง LINE
                            </button>
                        </td>
                    </tr>
                `;
            });
            tbody.innerHTML = html;
        } catch (err) {
            console.error('Load invoices error:', err);
        }
    },

    async generateMonthlyInvoices() {
        const cycle = document.getElementById('invoice-cycle-input').value;

        const bMonth = cycle + '-01';

        try {
            const res = await this.api(`/api/dormitories/${this.currentDorm.dorm_id}/invoices/generate`, {
                method: 'POST',
                body: JSON.stringify({ billing_month: bMonth }),
            });

            this.showToast(res.message, 'success');
            this.loadInvoices();
        } catch (err) {}
    },

    currentInvoiceData: null,

    async viewInvoiceModal(billId) {
        try {
            const data = await this.api(`/api/invoices/${billId}`);
            this.currentInvoiceData = data.invoice;
            const inv = this.currentInvoiceData;

            // Render HTML Invoice
            const container = document.getElementById('invoice-render-box');
            container.innerHTML = InvoiceGenerator.buildInvoiceHTML(inv);

            // Render PromptPay QR
            if (inv.promptpay_payload) {
                setTimeout(() => {
                    InvoiceGenerator.renderQRCode('invoice-qr-canvas-holder', inv.promptpay_payload);
                }, 100);
            }

            this.openModal('modal-invoice-view');
        } catch (err) {}
    },

    toggleSendSchedule(isSchedule) {
        const picker = document.getElementById('invoice-schedule-picker');
        if (picker) picker.style.display = isSchedule ? 'block' : 'none';
    },

    async downloadInvoiceJPEG() {
        if (!this.currentInvoiceData) return;
        const inv = this.currentInvoiceData;
        const fileName = `Invoice_${inv.room_number}_${inv.billing_month ? inv.billing_month.substring(0, 7) : 'bill'}`;
        await InvoiceGenerator.exportToJPEG('invoice-paper-target', fileName);
    },

    async sendCurrentInvoiceLine() {
        if (!this.currentInvoiceData) return;
        const inv = this.currentInvoiceData;

        const mode = document.querySelector('input[name="invoice-send-mode"]:checked').value;
        const scheduled_date = document.getElementById('inv-sched-date').value;
        const scheduled_time = document.getElementById('inv-sched-time').value;

        if (mode === 'schedule' && (!scheduled_date || !scheduled_time)) {
            this.showToast('กรุณาเลือกวันที่กำหนดส่งบิล', 'warning');
            return;
        }

        try {
            const res = await this.api(`/api/invoices/${inv.bill_id}/send-line`, {
                method: 'POST',
                body: JSON.stringify({
                    send_mode: mode,
                    scheduled_date,
                    scheduled_time,
                }),
            });

            this.showToast(res.message, 'success');
            this.closeModal('modal-invoice-view');
        } catch (err) {}
    },

    async sendAllInvoicesLineModal() {
        if (this.sendingAllInvoices) return;
        const cycle = document.getElementById('invoice-cycle-input').value;
        if (!cycle) {
            this.showToast('กรุณาเลือกรอบเดือน', 'warning');
            return;
        }
        if (!(await DormUI.confirm('ส่งใบแจ้งหนี้รอบ ' + cycle + ' เข้าสู่ LINE ทุกห้อง?'))) return;
        this.sendingAllInvoices = true;
        const box = document.getElementById('invoice-send-results');
        box.textContent = 'กำลังส่งใบแจ้งหนี้ กรุณารอสักครู่…';
        try {
            const result = await this.api(
                '/api/dormitories/' + this.currentDorm.dorm_id + '/invoices/send-all-line',
                { method: 'POST', body: JSON.stringify({ billing_month: cycle + '-01' }) },
            );
            box.replaceChildren();
            const summary = document.createElement('p');
            summary.textContent = result.total ? result.message : 'ไม่มีใบแจ้งหนี้ค้างชำระในรอบที่เลือก';
            box.append(summary);
            for (const item of result.results || []) {
                const p = document.createElement('p');
                const invoice = this.invoices.find((i) => i.bill_id === item.bill_id);
                p.textContent =
                    'ห้อง ' +
                    (invoice?.room_number || 'บิล #' + item.bill_id) +
                    ' · ' +
                    (item.sent ? 'LINE รับคำขอส่งแล้ว' : item.error);
                box.append(p);
            }
            this.showToast(summary.textContent, result.failed_count ? 'warning' : 'success');
        } catch (error) {
            box.textContent = error.message;
        } finally {
            this.sendingAllInvoices = false;
        }
    },

    // -------------------------------------------------------------
    // Repairs / Issues Management
    // -------------------------------------------------------------
    async loadRepairs() {
        if (!this.currentDorm) return;

        try {
            const data = await this.api(
                `/api/dormitories/${this.currentDorm.dorm_id}/issues?status=${document.getElementById('repair-state-filter')?.value || 'active'}`,
            );
            this.visibleRepairs = data.issues || [];
            this.repairs = [
                ...new Map(
                    [...(data.all_active || []), ...this.visibleRepairs].map((issue) => [
                        issue.issue_id,
                        issue,
                    ]),
                ).values(),
            ];
            this.activeRepairs =
                data.all_active || this.repairs.filter((i) => ['pending', 'in_progress'].includes(i.status));
            this.renderRepairCalendar();

            const tbody = document.getElementById('repairs-tbody');
            if (this.visibleRepairs.length === 0) {
                tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; padding: 30px; color: var(--text-muted);">ไม่มีรายการแจ้งซ่อมในระบบ</td></tr>`;
                return;
            }

            let html = '';
            this.visibleRepairs.forEach((rep) => {
                let statusBadge = '<span class="badge badge-warning">รอดำเนินการ</span>';
                if (rep.status === 'in_progress')
                    statusBadge = '<span class="badge badge-primary">กำลังซ่อม</span>';
                if (rep.status === 'done')
                    statusBadge = '<span class="badge badge-success">ซ่อมเสร็จแล้ว</span>';
                if (rep.status === 'cancelled')
                    statusBadge = '<span class="badge badge-danger">ยกเลิก</span>';

                const priorityBadge =
                    rep.priority === 'urgent'
                        ? '<span class="badge badge-danger">ด่วนมาก</span>'
                        : '<span class="badge badge-outline">ปกติ</span>';

                html += `
                    <tr>
                        <td style="font-weight: 700; color: var(--primary); font-size: 16px;">${rep.room_number}</td>
                        <td style="font-weight: 600;">${rep.tenant_name}</td>
                        <td>${this.equipmentLabel(rep)}</td>
                        <td>${priorityBadge}</td>
                        <td style="max-width: 250px;">${rep.description}</td>
                        <td>
                            ${rep.image_url ? `<a href="${rep.image_url}" target="_blank"><img src="${rep.image_url}" style="width: 48px; height: 48px; object-fit: cover; border-radius: 6px;"></a>` : '-'}
                        </td>
                        <td style="color: var(--text-muted); font-size: 13px;">${new Date(rep.reported_at).toLocaleDateString('th-TH')}</td>
                        <td>${statusBadge}</td>
                        <td style="text-align: right;">
                            <button class="btn btn-sm btn-primary" onclick="App.openRepairModal(${rep.issue_id})">
                                <span class="material-symbols-outlined" style="font-size: 16px;">edit_calendar</span> จัดการ
                            </button>
                        </td>
                    </tr>
                `;
            });
            tbody.innerHTML = html;
        } catch (err) {
            console.error('Load repairs error:', err);
        }
    },

    openRepairModal(issueId) {
        const rep = this.repairs.find((i) => i.issue_id === issueId);
        if (!rep) return;

        document.getElementById('repair-edit-id').value = issueId;
        document.getElementById('repair-status-select').value = rep.status;

        const photoBox = document.getElementById('repair-photo-box');
        if (rep.image_url) {
            photoBox.innerHTML = `<img src="${rep.image_url}" style="max-width: 100%; max-height: 220px; border-radius: 8px; object-fit: contain;">`;
        } else {
            photoBox.innerHTML = '';
        }

        this.openModal('modal-repair-details');
    },

    async submitUpdateRepair() {
        const issueId = document.getElementById('repair-edit-id').value;
        const status = document.getElementById('repair-status-select').value;
        const appointment_date = document.getElementById('repair-appointment-input').value;

        try {
            await this.api(`/api/issues/${issueId}`, {
                method: 'PUT',
                body: JSON.stringify({
                    status,
                    appointment_date,
                    after_image_base64: this.afterRepairPhoto || null,
                }),
            });

            this.showToast('อัปเดตสถานะการแจ้งซ่อมเรียบร้อยแล้ว', 'success');
            this.closeModal('modal-repair-details');
            this.loadRepairs();
        } catch (err) {}
    },

    // -------------------------------------------------------------
    // Staff Management (สิทธิ์ 13+ รายการ)
    // -------------------------------------------------------------
    async loadStaff() {
        if (!this.currentDorm) return;

        try {
            const data = await this.api(`/api/dormitories/${this.currentDorm.dorm_id}/staff`);
            this.staff = data.staff || [];

            const tbody = document.getElementById('staff-tbody');
            if (this.staff.length === 0) {
                tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 30px; color: var(--text-muted);">ยังไม่มีเจ้าหน้าที่ในหอพักนี้</td></tr>`;
                return;
            }

            let html = '';
            this.staff.forEach((s) => {
                const perms = [];
                if (s.can_manage_rooms) perms.push('ห้องพัก');
                if (s.can_review_registrations) perms.push('ตรวจเอกสาร');
                if (s.can_record_water || s.can_record_electric) perms.push('จดมิเตอร์');
                if (s.can_manage_bills) perms.push('ออกบิล');
                if (s.can_verify_payments) perms.push('ตรวจสลิป');
                if (s.can_manage_repairs) perms.push('แจ้งซ่อม');

                const permChips = perms
                    .map((p) => `<span class="tag-chip" style="font-size: 11px;">${p}</span>`)
                    .join(' ');

                html += `
                    <tr>
                        <td style="font-weight: 700;">${s.full_name}</td>
                        <td>${s.email}</td>
                        <td>${s.phone || '-'}</td>
                        <td style="max-width: 250px;">${permChips || 'ทั่วไป'}</td>
                        <td>${s.is_active ? '<span class="badge badge-success">เปิดใช้งาน</span>' : '<span class="badge badge-danger">ระงับ</span>'}</td>
                        <td style="text-align: right;">
                            ${
                                s.is_active
                                    ? `
                            <button class="btn btn-sm btn-outline" style="color: var(--danger);" onclick="App.deactivateStaff(${s.membership_id}, '${s.full_name}')">
                                <span class="material-symbols-outlined" style="font-size: 16px;">person_off</span> ระงับ
                            </button>`
                                    : ''
                            }
                        </td>
                    </tr>
                `;
            });
            tbody.innerHTML = html;
        } catch (err) {
            console.error('Load staff error:', err);
        }
    },

    openAddStaffModal() {
        document.getElementById('staff-name').value = '';
        document.getElementById('staff-email').value = '';
        document.getElementById('staff-phone').value = '';
        document.getElementById('staff-password').value = '';
        this.openModal('modal-add-staff');
    },

    async submitAddStaff() {
        const full_name = document.getElementById('staff-name').value.trim();
        const email = document.getElementById('staff-email').value.trim();
        const phone = document.getElementById('staff-phone').value.trim();
        const password = document.getElementById('staff-password').value;

        if (!full_name || !email || !password) {
            this.showToast('กรุณากรอกชื่อ อีเมล และรหัสผ่าน', 'warning');
            return;
        }

        const can_manage_rooms = document.getElementById('perm-rooms').checked;
        const can_review_registrations = document.getElementById('perm-reg').checked;
        const can_manage_tenancies = document.getElementById('perm-tenancies').checked;
        const can_capture_water = document.getElementById('perm-cap-water').checked;
        const can_capture_electric = document.getElementById('perm-cap-elec').checked;
        const can_record_water = document.getElementById('perm-rec-water').checked;
        const can_record_electric = document.getElementById('perm-rec-elec').checked;
        const can_review_water = document.getElementById('perm-rev-water').checked;
        const can_review_electric = document.getElementById('perm-rev-elec').checked;
        const can_manage_bills = document.getElementById('perm-bills').checked;
        const can_verify_payments = document.getElementById('perm-verify').checked;
        const can_manage_repairs = document.getElementById('perm-repairs').checked;
        const can_send_notifications = document.getElementById('perm-notif').checked;

        try {
            await this.api(`/api/dormitories/${this.currentDorm.dorm_id}/staff`, {
                method: 'POST',
                body: JSON.stringify({
                    full_name,
                    email,
                    phone,
                    password,
                    can_manage_rooms,
                    can_review_registrations,
                    can_manage_tenancies,
                    can_capture_water,
                    can_capture_electric,
                    can_record_water,
                    can_record_electric,
                    can_review_water,
                    can_review_electric,
                    can_manage_bills,
                    can_verify_payments,
                    can_manage_repairs,
                    can_send_notifications,
                }),
            });

            this.showToast('เพิ่มเจ้าหน้าที่และกำหนดสิทธิ์สำเร็จ', 'success');
            this.closeModal('modal-add-staff');
            this.loadStaff();
        } catch (err) {}
    },

    async deactivateStaff(membershipId, name) {
        if (!(await DormUI.confirm(`ยืนยันการระงับสิทธิ์เจ้าหน้าที่ ${name} ใช่หรือไม่?`))) return;
        try {
            await this.api(`/api/dormitories/${this.currentDorm.dorm_id}/staff/${membershipId}`, {
                method: 'DELETE',
            });
            this.showToast(`ระงับสิทธิ์เจ้าหน้าที่ ${name} เรียบร้อยแล้ว`, 'info');
            this.loadStaff();
        } catch (err) {}
    },

    // -------------------------------------------------------------
    // Payments Verification
    // -------------------------------------------------------------
    async loadPayments() {
        if (!this.currentDorm) return;

        try {
            const month = document.getElementById('payment-cycle-input').value;
            const data = await this.api(
                `/api/dormitories/${this.currentDorm.dorm_id}/payments?billing_month=${month}-01`,
            );
            this.payments = data.payments || [];

            const tbody = document.getElementById('payments-tbody');
            if (this.payments.length === 0) {
                tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 30px; color: var(--text-muted);">ไม่มีรายการชำระเงินที่ต้องตรวจสอบ</td></tr>`;
                return;
            }

            let html = '';
            this.payments.forEach((p) => {
                let statusBadge = '<span class="badge badge-warning">รอตรวจสอบ</span>';
                if (p.verify_status === 'verified')
                    statusBadge = '<span class="badge badge-success">ยืนยันแล้ว</span>';
                if (p.verify_status === 'rejected')
                    statusBadge = '<span class="badge badge-danger">ปฏิเสธสลิป</span>';

                html += `
                    <tr>
                        <td style="font-weight: 700; color: var(--primary); font-size: 16px;">${p.room_number}</td>
                        <td style="font-weight: 600;">${p.tenant_name}</td>
                        <td>${p.billing_month ? p.billing_month.substring(0, 7) : '-'}</td>
                        <td style="font-weight: 700; font-size: 16px; color: #1e3a8a;">${Number(p.amount).toLocaleString()} ฿</td>
                        <td style="color: var(--text-muted); font-size: 13px;">${new Date(p.paid_at).toLocaleString('th-TH', { hour12: false })}</td>
                        <td>
                            ${p.payment_proof_url ? `<a href="${p.payment_proof_url}" target="_blank"><img src="${p.payment_proof_url}" style="width: 48px; height: 48px; object-fit: cover; border-radius: 6px;"></a>` : '-'}
                        </td>
                        <td>${statusBadge}</td>
                        <td style="text-align: right;">
                            <button class="btn btn-sm btn-primary" onclick="App.openVerifySlipModal(${p.payment_id})">
                                <span class="material-symbols-outlined" style="font-size: 16px;">verified</span> ตรวจสลิป
                            </button>
                        </td>
                    </tr>
                `;
            });
            tbody.innerHTML = html;
        } catch (err) {
            console.error('Load payments error:', err);
        }
    },

    openVerifySlipModal(paymentId) {
        const p = this.payments.find((pay) => pay.payment_id === paymentId);
        if (!p) return;

        document.getElementById('verify-payment-id').value = paymentId;
        const container = document.getElementById('slip-preview-container');
        container.innerHTML = `
            <div style="font-size: 14px; margin-bottom: 10px;">
                <b>ห้อง ${p.room_number}</b> | ผู้เช่า: ${p.tenant_name} | <b>ยอดแจ้งชำระ: ${Number(p.amount).toLocaleString()} ฿</b>
            </div>
            <a href="${p.payment_proof_url}" target="_blank">
                <img src="${p.payment_proof_url}" style="max-width: 100%; max-height: 400px; border-radius: 8px; object-fit: contain; box-shadow: 0 4px 20px rgba(0,0,0,0.1);">
            </a>
        `;
        document.getElementById('slip-reject-note').value = '';
        this.openModal('modal-verify-slip');
    },

    async submitVerifyPayment(status) {
        const paymentId = document.getElementById('verify-payment-id').value;
        const review_note = document.getElementById('slip-reject-note').value.trim();

        if (status === 'rejected' && !review_note) {
            this.showToast('กรุณาระบุเหตุผลการปฏิเสธสลิป', 'warning');
            return;
        }

        try {
            const res = await this.api(`/api/payments/${paymentId}/verify`, {
                method: 'POST',
                body: JSON.stringify({ verify_status: status, review_note }),
            });

            this.showToast(res.message, 'success');
            this.closeModal('modal-verify-slip');
            this.loadPayments();
            this.loadInvoices();
        } catch (err) {}
    },

    // -------------------------------------------------------------
    // Settings Management
    // -------------------------------------------------------------
    async loadSettings() {
        if (!this.currentDorm) return;

        try {
            const data = await this.api(`/api/dormitories/${this.currentDorm.dorm_id}`);
            const dorm = data.dormitory;

            document.getElementById('set-dorm-name').value = dorm.name || '';
            document.getElementById('set-dorm-address').value = dorm.address || '';
            document.getElementById('set-dorm-phone').value = dorm.phone || '';
            document.getElementById('set-dorm-promptpay').value = dorm.promptpay_id || '';

            if (dorm.line_oa) {
                document.getElementById('set-line-channel-id').value = dorm.line_oa.channel_id || '';
                document.getElementById('set-line-liff-id').value = dorm.line_oa.provider_id || '';
            }

            this.renderDocumentRequirements(dorm.document_requirements || []);
        } catch (err) {
            console.error('Load settings error:', err);
        }
    },

    renderDocumentRequirements(list) {
        const container = document.getElementById('set-doc-requirements-list');
        if (!container) return;

        let html = '';
        list.forEach((doc) => {
            html += `
                <div style="display: flex; justify-content: space-between; align-items: center; background: white; padding: 8px 12px; border-radius: 6px; border: 1px solid var(--border-color); margin-bottom: 6px;">
                    <span style="font-weight: 600; font-size: 13px;">📄 ${doc.document_name}</span>
                    <button class="btn btn-sm btn-outline" style="color: var(--danger); padding: 2px 6px;" onclick="App.deleteDocRequirement(${doc.requirement_id})">
                        <span class="material-symbols-outlined" style="font-size: 16px;">delete</span>
                    </button>
                </div>
            `;
        });
        container.innerHTML =
            html ||
            '<div style="color: var(--text-muted); font-size: 13px;">ยังไม่มีการกำหนดเอกสารที่ต้องการ</div>';
    },

    async addDocumentRequirement() {
        const input = document.getElementById('new-doc-req-input');
        const document_name = input.value.trim();
        if (!document_name) return;

        try {
            await this.api(`/api/dormitories/${this.currentDorm.dorm_id}/document-requirements`, {
                method: 'POST',
                body: JSON.stringify({ document_name }),
            });

            this.showToast('เพิ่มรายการเอกสารเรียบร้อยแล้ว', 'success');
            input.value = '';
            this.loadSettings();
        } catch (err) {}
    },

    async deleteDocRequirement(id) {
        try {
            await this.api(`/api/document-requirements/${id}`, { method: 'DELETE' });
            this.showToast('ลบรายการเอกสารแล้ว', 'info');
            this.loadSettings();
        } catch (err) {}
    },

    async saveDormSettings() {
        const name = document.getElementById('set-dorm-name').value.trim();
        const address = document.getElementById('set-dorm-address').value.trim();
        const phone = document.getElementById('set-dorm-phone').value.trim();
        const promptpay_id = document.getElementById('set-dorm-promptpay').value.trim();

        try {
            await this.api(`/api/dormitories/${this.currentDorm.dorm_id}/settings`, {
                method: 'PUT',
                body: JSON.stringify({
                    name,
                    address,
                    phone,
                    promptpay_id,
                }),
            });

            this.showToast('บันทึกการตั้งค่าหอพักเรียบร้อยแล้ว', 'success');
            this.currentDorm.name = name;
            this.currentDorm.address = address;
            this.currentDorm.phone = phone;
            this.currentDorm.promptpay_id = promptpay_id;
            this.updateDormHeaderFooter();
        } catch (err) {}
    },

    // -------------------------------------------------------------
    // Modal Helpers
    // -------------------------------------------------------------
    openModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.classList.add('active');
            document.body.style.overflow = 'hidden';
        }
    },

    closeModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.classList.remove('active');
            document.body.style.overflow = '';
        }
    },
};

// Start application on page load
window.addEventListener('DOMContentLoaded', () => {
    App.init();
});
