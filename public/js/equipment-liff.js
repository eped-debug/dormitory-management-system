/* Equipment selection follows the authenticated tenant's current room. */
(() => {
    const $ = (id) => document.getElementById(id),
        category = $('repair-category'),
        equipment = $('repair-equipment');
    const fill = (select, items, placeholder) => {
        select.replaceChildren(new Option(placeholder, ''));
        items.forEach(([value, text]) => select.append(new Option(text, value)));
    };
    const bankBox = document.createElement('section');
    bankBox.className = 'liff-card';
    const heading = document.createElement('h3');
    heading.textContent = 'บัญชีธนาคารสำหรับโอนเงิน';
    bankBox.append(heading);
    const bankList = document.createElement('div');
    bankBox.append(bankList);
    $('tab-content-payment').append(bankBox);
    const render = () => {
        bankList.replaceChildren();
        const banks = LiffApp.portalData?.bank_accounts || [];
        bankBox.hidden = !banks.length;
        banks.forEach((b) => {
            const p = document.createElement('p');
            p.textContent = b.bank_name + ' · ' + b.bank_account_number + ' · ' + b.bank_account_name;
            bankList.append(p);
        });
        const items = LiffApp.portalData?.equipment || [],
            oldCategory = category.value,
            oldEquipment = equipment.value;
        fill(
            category,
            [...new Set(items.map((e) => e.category_name))].map((x) => [x, x]),
            items.length ? 'เลือกหมวด' : 'เจ้าของยังไม่กำหนดรายการอุปกรณ์ให้แจ้งซ่อม',
        );
        if (items.some((e) => e.category_name === oldCategory)) category.value = oldCategory;
        fill(
            equipment,
            items
                .filter((e) => e.category_name === category.value)
                .map((e) => [
                    e.room_equipment_id,
                    e.equipment_name + (e.details ? ' (' + e.details + ')' : ''),
                ]),
            'เลือกอุปกรณ์หนึ่งรายการ',
        );
        if ([...equipment.options].some((x) => x.value === oldEquipment)) equipment.value = oldEquipment;
        equipment.disabled = !category.value;
    };
    category.addEventListener('change', render);
    const check = LiffApp.checkStatus;
    LiffApp.checkStatus = async function (...args) {
        const r = await check.apply(this, args);
        render();
        return r;
    };
    const submit = LiffApp.submitRepairIssue;
    LiffApp.submitRepairIssue = async function (event) {
        event.preventDefault();
        if (this.sendingRepair) return;
        if (!category.value || !equipment.value || !this.currentRepairPhotoBase64) {
            DormUI.notice('เลือกหมวด อุปกรณ์หนึ่งรายการ และถ่ายหรือแนบรูปก่อนซ่อม');
            return;
        }
        this.sendingRepair = true;
        const button =
            $('form-repair')?.querySelector('button[type=submit]') ||
            equipment.closest('form')?.querySelector('button[type=submit]');
        if (button) button.disabled = true;
        try {
            return await submit.call(this, event);
        } finally {
            this.sendingRepair = false;
            if (button) button.disabled = false;
        }
    };
})();
