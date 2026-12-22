import { auth, db } from './firebase-config.js?v=3.9';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { collection, getDocs, addDoc, query, where } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const clientSelect = document.getElementById('client-select');
const form = document.getElementById('os-form');
let currentUser = null;

function ajustarCanvas(canvas) {
    if (!canvas) return;
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = canvas.offsetWidth * ratio;
    canvas.height = canvas.offsetHeight * ratio;
    canvas.getContext("2d").scale(ratio, ratio);
}

const clientCanvas = document.getElementById('client-pad');
ajustarCanvas(clientCanvas);

const clientPad = clientCanvas ? new SignaturePad(clientCanvas) : null;

document.getElementById('clear-client')?.addEventListener('click', () => clientPad && clientPad.clear());

async function loadClientsDropdown() {
    if (!clientSelect || !currentUser) return;

    try {
        const q = query(collection(db, "clients"), where("ownerId", "==", currentUser.uid));
        const querySnapshot = await getDocs(q);
        clientSelect.innerHTML = '<option value="">Selecione um cliente...</option>';

        if (querySnapshot.empty) {
            clientSelect.innerHTML = '<option value="">Nenhum cliente cadastrado</option>';
            return;
        }

        querySnapshot.forEach((docSnap) => {
            const client = docSnap.data();
            const option = document.createElement('option');
            option.value = docSnap.id;
            option.dataset.clientName = client.name || client.razaoSocial || 'Cliente sem nome';
            option.dataset.clientEmail = client.email || '';
            option.textContent = `${client.name || client.razaoSocial} (${client.document || client.cnpj || 'N/A'})`;
            clientSelect.appendChild(option);
        });
    } catch (error) {
        console.error("Erro ao carregar clientes:", error);
        clientSelect.innerHTML = '<option value="">Erro ao carregar clientes</option>';
    }
}

async function uploadAnexosParaImgBB() {
    const rows = document.querySelectorAll('.anexo-row');
    if (!rows || rows.length === 0) return [];

    const attachments = [];
    const apiKey = "760f9d5337196e65847ca8351f92398f";

    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const titleInput = row.querySelector('.anexo-titulo');
        const fileInput = row.querySelector('.anexo-ficheiro');
        const title = titleInput ? titleInput.value.trim() || `Anexo ${i + 1}` : `Anexo ${i + 1}`;

        if (!fileInput || !fileInput.files || fileInput.files.length === 0) continue;

        const file = fileInput.files[0];
        const formData = new FormData();
        formData.append("image", file);

        try {
            const response = await fetch(`https://api.imgbb.com/1/upload?key=${apiKey}`, {
                method: "POST",
                body: formData
            });
            const data = await response.json();
            if (data.success) {
                attachments.push({ title, url: data.data.url });
            } else {
                console.error("Falha no ImgBB para a imagem:", file.name, data);
            }
        } catch (error) {
            console.error("Erro de rede no upload da imagem:", file.name, error);
        }
    }

    return attachments;
}

if (form) {
    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!currentUser) {
            alert("Sessão expirada. Faça login novamente.");
            return;
        }

        const assinaturaRemotaAtiva = document.getElementById('assinatura-remota')?.checked || false;
        const hasLocalClientSig = clientPad && !clientPad.isEmpty();

        if (!assinaturaRemotaAtiva && clientPad && !hasLocalClientSig) {
            alert("A assinatura do Cliente é obrigatória ou ative o envio remoto.");
            return;
        }

        alert("A processar dados e a guardar a Ordem de Serviço. Aguarde um instante...");

        const attachments = await uploadAnexosParaImgBB();
        const selectedOption = clientSelect.options[clientSelect.selectedIndex];

        const temHora = document.getElementById('tem-hora').value === 'sim';
        const valorHora = parseFloat(document.getElementById('valor-hora').value) || 0;
        const timeStartManha = document.getElementById('time-start-manha').value;
        const timeEndManha = document.getElementById('time-end-manha').value;
        const timeStartTarde = document.getElementById('time-start-tarde').value;
        const timeEndTarde = document.getElementById('time-end-tarde').value;

        let minutosTotais = 0;
        if (temHora) {
            if (timeStartManha && timeEndManha) {
                const diffM = new Date(timeEndManha) - new Date(timeStartManha);
                if (diffM > 0) minutosTotais += diffM / (1000 * 60);
            }
            if (timeStartTarde && timeEndTarde) {
                const diffT = new Date(timeEndTarde) - new Date(timeStartTarde);
                if (diffT > 0) minutosTotais += diffT / (1000 * 60);
            }
        }
        if (minutosTotais < 0) minutosTotais = 0;

        const horasDecimais = minutosTotais / 60;
        const valorHorasTotal = temHora ? (horasDecimais * valorHora) : 0;
        const horasExatas = Math.floor(minutosTotais / 60);
        const minutosRestantes = minutosTotais % 60;
        const totalHoursText = `${horasExatas}h ${minutosRestantes}m`;

        const temKm = document.getElementById('tem-km').value === 'sim';
        const valorKm = parseFloat(document.getElementById('valor-km').value) || 0;
        const kmIda = parseFloat(document.getElementById('km-ida').value) || 0;
        const kmVolta = parseFloat(document.getElementById('km-volta').value) || 0;
        const totalKm = kmIda + kmVolta;
        const valorKmTotal = temKm ? (totalKm * valorKm) : 0;

        const temCombustivel = document.getElementById('tem-combustivel').value === 'sim';
        const valorLitro = parseFloat(document.getElementById('valor-litro').value) || 0;
        const combustivelLitros = parseFloat(document.getElementById('combustivel-litros').value) || 0;
        const valorCombustivelTotal = temCombustivel ? (combustivelLitros * valorLitro) : 0;

        const totalValue = valorHorasTotal + valorKmTotal + valorCombustivelTotal;
        const technicianSignature = localStorage.getItem('rg_assinatura_tecnico') || null;
        const customerSignature = hasLocalClientSig ? clientPad.toDataURL() : null;

        const osData = {
            ownerId: currentUser.uid,
            clientId: clientSelect.value,
            clientName: selectedOption ? selectedOption.dataset.clientName : '',
            clientEmail: selectedOption ? selectedOption.dataset.clientEmail : '',
            equipment: document.getElementById('equipment').value,
            brand: document.getElementById('brand').value,
            model: document.getElementById('model').value,
            serialNumber: document.getElementById('serial-number').value,
            serviceNature: document.getElementById('service-nature').value,
            serviceArea: document.getElementById('service-area').value,
            temHora: temHora ? 'sim' : 'nao',
            valorHora: valorHora.toFixed(2),
            timeStartManha: timeStartManha || "",
            timeEndManha: timeEndManha || "",
            timeStartTarde: timeStartTarde || "",
            timeEndTarde: timeEndTarde || "",
            totalHours: horasDecimais.toFixed(2),
            totalHoursText,
            valorHorasTotal: valorHorasTotal.toFixed(2),
            temKm: temKm ? 'sim' : 'nao',
            valorKm: valorKm.toFixed(2),
            kmIda,
            kmVolta,
            totalKm,
            valorKmTotal: valorKmTotal.toFixed(2),
            temCombustivel: temCombustivel ? 'sim' : 'nao',
            valorLitro: valorLitro.toFixed(2),
            combustivelLitros,
            valorCombustivelTotal: valorCombustivelTotal.toFixed(2),
            totalValue: totalValue.toFixed(2),
            description: document.getElementById('description').value,
            paymentTerms: document.getElementById('payment-terms').value,
            attachments,
            imageUrls: attachments.map(a => a.url),
            technicianName: document.getElementById('technician-name').value,
            technicianSignature,
            customerSignature,
            signatureStatus: customerSignature ? 'signed' : 'pending',
            createdAt: new Date()
        };

        try {
            const osRef = await addDoc(collection(db, "service_orders"), osData);

            if (!customerSignature) {
                const reqRef = await addDoc(collection(db, "signature_requests"), {
                    ownerId: currentUser.uid,
                    osId: osRef.id,
                    clientName: osData.clientName,
                    clientEmail: osData.clientEmail,
                    equipment: osData.equipment,
                    status: 'pending',
                    signatureBase64: null,
                    createdAt: new Date()
                });
                const signUrl = new URL(`assinar.html?id=${encodeURIComponent(reqRef.id)}`, window.location.href).toString();
                try {
                    await navigator.clipboard?.writeText(signUrl);
                } catch (_) {}
                alert(`O.S. registada! Link de assinatura copiado:\n${signUrl}`);
            } else {
                alert("Ordem de Serviço registada com sucesso!");
            }

            form.reset();
            if (clientPad) clientPad.clear();
            window.location.href = "index.html";
        } catch (error) {
            console.error("Erro ao guardar O.S.:", error);
            alert("Ocorreu um erro ao gravar a O.S. Verifique a consola.");
        }
    });
}

onAuthStateChanged(auth, async (user) => {
    currentUser = user || null;
    if (currentUser) await loadClientsDropdown();
});
