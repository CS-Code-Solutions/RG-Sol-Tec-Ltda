import { auth, db } from './firebase-config.js?v=3.9';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { collection, getDocs, query, where, addDoc, updateDoc, doc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const historyListDiv = document.getElementById('history-list');
const btnFilter = document.getElementById('btn-filter') || document.getElementById('apply-filters');

let currentUser = null;
let allOrders = [];
let clientsMap = {};
let signatureRequestsByOs = {};

function escapeHtml(value = '') {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function toMillis(val) {
    if (!val) return 0;
    if (typeof val.toMillis === 'function') return val.toMillis();
    if (val instanceof Date) return val.getTime();
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
}

function gerarTokenSeguro() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID().replace(/-/g, '');
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

async function getBase64ImageFromUrl(imageUrl) {
    try {
        const response = await fetch(imageUrl, { cache: 'no-store' });
        if (!response.ok) return null;
        const blob = await response.blob();
        return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    } catch (e) {
        console.warn("Não foi possível carregar o logótipo:", e);
        return null;
    }
}

function detectarFormatoImagem(dataUrl) {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return null;
    if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')) return 'JPEG';
    if (dataUrl.startsWith('data:image/webp')) return 'WEBP';
    return 'PNG';
}

function adicionarImagemSegura(docPDF, source, x, y, w, h) {
    if (!source) return false;
    const format = detectarFormatoImagem(source);
    if (!format) return false;
    try {
        docPDF.addImage(source, format, x, y, w, h);
        return true;
    } catch (err) {
        console.warn("Falha ao inserir imagem no PDF:", err);
        return false;
    }
}

async function carregarClientesMapa() {
    if (!currentUser) return;
    try {
        const q = query(collection(db, "clients"), where("ownerId", "==", currentUser.uid));
        const querySnapshot = await getDocs(q);
        clientsMap = {};
        querySnapshot.forEach((docSnap) => {
            clientsMap[docSnap.id] = docSnap.data();
        });
    } catch (error) {
        console.warn("Erro ao carregar mapa de clientes:", error?.code || error);
    }
}

async function carregarSolicitacoesAssinatura() {
    if (!currentUser) return;
    try {
        const q = query(collection(db, "signature_requests"), where("ownerId", "==", currentUser.uid));
        const querySnapshot = await getDocs(q);
        signatureRequestsByOs = {};

        for (const docSnap of querySnapshot.docs) {
            const req = { id: docSnap.id, ...docSnap.data() };
            if (!req.osId) continue;

            const existing = signatureRequestsByOs[req.osId];
            if (!existing || req.signatureBase64) {
                signatureRequestsByOs[req.osId] = req;
            }

            if (req.signatureBase64 && req.status === 'signed') {
                const osObj = allOrders.find(item => item.id === req.osId);
                if (osObj && !osObj.customerSignature) {
                    osObj.customerSignature = req.signatureBase64;
                    osObj.signatureStatus = 'signed';
                    try {
                        await updateDoc(doc(db, "service_orders", req.osId), {
                            customerSignature: req.signatureBase64,
                            signatureStatus: 'signed'
                        });
                    } catch (_) {}
                }
            }
        }
    } catch (error) {
        console.warn("Erro ao carregar solicitações de assinatura:", error?.code || error);
    }
}

window.gerarLinkAssinatura = async function(osId) {
    if (!currentUser) {
        alert("Sessão expirada. Faça login novamente.");
        return;
    }
    const os = allOrders.find(item => item.id === osId);
    if (!os) return;

    try {
        let existing = signatureRequestsByOs[osId];
        if (!existing || !existing.token) {
            const token = gerarTokenSeguro();
            const osNumber = os.osNumber ? String(os.osNumber).padStart(5, '0') : '';
            const ref = await addDoc(collection(db, "signature_requests"), {
                ownerId: currentUser.uid,
                osId,
                osNumber,
                clientName: os.clientName || clientsMap[os.clientId]?.name || '',
                clientEmail: os.clientEmail || clientsMap[os.clientId]?.email || '',
                equipment: os.equipment || '',
                token,
                status: 'pending',
                signatureBase64: null,
                createdAt: new Date()
            });
            existing = { id: ref.id, osId, osNumber, token, status: 'pending' };
            signatureRequestsByOs[osId] = existing;
        }

        const url = new URL(`assinar.html?req=${encodeURIComponent(existing.id)}&token=${encodeURIComponent(existing.token)}`, window.location.href).toString();
        try {
            await navigator.clipboard?.writeText(url);
            alert(`Link de assinatura copiado:\n${url}`);
        } catch (_) {
            prompt("Copie o link de assinatura:", url);
        }
    } catch (error) {
        console.error("Erro ao gerar link de assinatura:", error);
        alert(`Erro ao gerar link (${error?.code || 'desconhecido'}).`);
    }
};

async function loadHistory(startDate = null, endDate = null) {
    if (!historyListDiv) return;

    if (!currentUser) {
        historyListDiv.innerHTML = "<p>A aguardar autenticação...</p>";
        return;
    }

    try {
        const q = query(collection(db, "service_orders"), where("ownerId", "==", currentUser.uid));
        const querySnapshot = await getDocs(q);

        historyListDiv.innerHTML = "";
        allOrders = [];

        if (querySnapshot.empty) {
            historyListDiv.innerHTML = "<p>Nenhuma Ordem de Serviço registada.</p>";
            return;
        }

        querySnapshot.forEach((docSnap) => {
            allOrders.push({ id: docSnap.id, ...docSnap.data() });
        });

        allOrders.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

        await carregarSolicitacoesAssinatura();

        let html = "";
        allOrders.forEach((os) => {
            const dataRef = os.timeEndTarde || os.timeEnd || os.timeStartManha || os.timeStart || '';
            if (startDate || endDate) {
                const osDate = dataRef.includes('T') ? dataRef.split('T')[0] : dataRef.slice(0, 10);
                if (startDate && (!osDate || osDate < startDate)) return;
                if (endDate && (!osDate || osDate > endDate)) return;
            }

            const clientInfo = clientsMap[os.clientId] || {};
            const clientName = clientInfo.name || clientInfo.razaoSocial || os.clientName || 'N/A';
            const horasValor = os.valorHorasTotal ?? os.valorDasHoras ?? '0.00';
            const maoDeObra = os.laborValueManual ?? '0.00';
            const dataInicio = os.timeStartManha || os.timeStart || 'N/A';
            const dataFim = os.timeEndTarde || os.timeEnd || 'N/A';
            const sigReq = signatureRequestsByOs[os.id];
            const assinaturaOk = Boolean(os.customerSignature || sigReq?.signatureBase64);

            html += `
                <div style="background: #fff; margin-bottom: 15px; padding: 15px; border-radius: 6px; border: 1px solid #ddd; box-shadow: 0 2px 4px rgba(0,0,0,0.05);">
                    <h3 style="margin: 0 0 10px 0; color: #007BFF;">Cliente: ${escapeHtml(clientName)}</h3>
                    <p style="margin: 4px 0;"><strong>Equipamento:</strong> ${escapeHtml(os.equipment || 'N/A')} (Marca: ${escapeHtml(os.brand || '-')} / Mod: ${escapeHtml(os.model || '-')})</p>
                    <p style="margin: 4px 0;"><strong>Tipo:</strong> ${escapeHtml(os.serviceNature || '')} / ${escapeHtml(os.serviceArea || '')}</p>
                    <p style="margin: 4px 0;"><strong>Manutentor:</strong> ${escapeHtml(os.technicianName || 'N/A')}</p>
                    <p style="margin: 4px 0; font-size: 13px; color: #666;">
                        <strong>Início:</strong> ${escapeHtml(dataInicio)} | <strong>Fim:</strong> ${escapeHtml(dataFim)}
                    </p>
                    <p style="margin: 4px 0; font-size: 13px; color: #444;">
                        <strong>Horas:</strong> ${escapeHtml(os.totalHoursText || os.totalHours || '0')}h (${escapeHtml(horasValor)}) | <strong>Mão de Obra:</strong> ${escapeHtml(maoDeObra)}
                    </p>
                    <p style="margin: 4px 0; font-size: 14px;">
                        <strong>Valor Total:</strong> <span style="color: #28a745; font-weight: bold;">${escapeHtml(os.totalValue || '0.00')}</span>
                    </p>
                    <div style="margin-top: 12px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap;">
                        <span style="font-size: 12px; background: ${assinaturaOk ? '#e6f4ea' : '#fef7e0'}; color: ${assinaturaOk ? '#137333' : '#b06000'}; padding: 4px 8px; border-radius: 4px;">
                            ${assinaturaOk ? 'Assinaturas OK' : 'Assinatura Pendente'}
                        </span>
                        <button type="button" onclick="gerarEPartilharPDF('${os.id}')" style="background: #28a745; color: white; border: none; padding: 8px 14px; cursor: pointer; border-radius: 4px; font-size: 13px; font-weight: bold;">
                            📄 Gerar Relatório Modelo RG
                        </button>
                        <button type="button" onclick="gerarLinkAssinatura('${os.id}')" style="background: #007bff; color: white; border: none; padding: 8px 12px; cursor: pointer; border-radius: 4px; font-size: 13px;">
                            🔗 Link Assinatura
                        </button>
                    </div>
                </div>
            `;
        });

        historyListDiv.innerHTML = html || "<p>Nenhuma O.S. encontrada para o intervalo de datas selecionado.</p>";
    } catch (error) {
        console.error("Erro ao carregar histórico:", error);
        historyListDiv.innerHTML = `<p>Erro ao carregar os dados do histórico (${escapeHtml(error?.code || 'desconhecido')}).</p>`;
    }
}

window.gerarEPartilharPDF = async function(osId) {
    try {
        const os = allOrders.find(item => item.id === osId);
        if (!os) return alert("Ordem de Serviço não encontrada!");
        if (!window.jspdf || !window.jspdf.jsPDF) throw new Error("Biblioteca jsPDF não carregada na página.");

        const clientInfo = clientsMap[os.clientId] || {};
        const sigReq = signatureRequestsByOs[os.id];
        const customerSignature = os.customerSignature || sigReq?.signatureBase64 || null;
        const { jsPDF } = window.jspdf;
        const docPDF = new jsPDF();

        const empresa = {
            nome: "RG Soluções Técnicas",
            razaoSocial: "RG Soluções Técnicas Ltda",
            email: "contato@rgsolucoes.com",
            cnpj: "00.000.000/0001-00"
        };

        const dataEmissao = new Date().toLocaleDateString('pt-BR');
        const logoBase64 = await getBase64ImageFromUrl('img/logo.png');
        adicionarImagemSegura(docPDF, logoBase64, 20, 10, 32, 14);

        docPDF.setFont("helvetica", "bold");
        docPDF.setFontSize(13);
        docPDF.text("Orçamento / Manutenção Técnica", 58, 15);
        docPDF.setFontSize(9);
        docPDF.setFont("helvetica", "normal");
        docPDF.text(`Em: ${dataEmissao}`, 155, 15);
        docPDF.setLineWidth(0.4);
        docPDF.line(20, 27, 190, 27);

        let y = 33;
        docPDF.setFillColor(230, 235, 245);
        docPDF.rect(20, y, 170, 7, 'F');
        docPDF.setFont("helvetica", "bold");
        docPDF.setFontSize(10);
        docPDF.text("Empresa responsável", 22, y + 5);

        y += 7;
        docPDF.setFont("helvetica", "normal");
        docPDF.setFontSize(9);
        docPDF.text(`Nome: ${empresa.nome}`, 22, y + 5);
        docPDF.text(`Razão social: ${empresa.razaoSocial}`, 105, y + 5);
        docPDF.text(`E-mail de contato: ${empresa.email}`, 22, y + 11);
        docPDF.text(`CNPJ: ${empresa.cnpj}`, 105, y + 11);

        y += 18;
        docPDF.setFillColor(230, 235, 245);
        docPDF.rect(20, y, 170, 7, 'F');
        docPDF.setFont("helvetica", "bold");
        docPDF.text("Cliente", 22, y + 5);

        y += 7;
        docPDF.setFont("helvetica", "normal");
        docPDF.text(`Nome: ${clientInfo.name || os.clientName || 'N/A'}`, 22, y + 5);
        docPDF.text(`Razão social: ${clientInfo.razaoSocial || '-'}`, 105, y + 5);
        docPDF.text(`E-mail: ${clientInfo.email || clientInfo.clientEmail || os.clientEmail || '-'}`, 22, y + 11);
        docPDF.text(`CNPJ/CPF: ${clientInfo.document || clientInfo.cnpj || '-'}`, 105, y + 11);
        docPDF.text(`Endereço: ${clientInfo.address || '-'}`, 22, y + 17);

        y += 24;
        docPDF.setFillColor(230, 235, 245);
        docPDF.rect(20, y, 170, 7, 'F');
        docPDF.setFont("helvetica", "bold");
        docPDF.text("Horário", 22, y + 5);

        const chegada = os.timeStartManha || os.timeStart || 'N/A';
        const saida = os.timeEndTarde || os.timeEnd || 'N/A';
        y += 7;
        docPDF.setFont("helvetica", "normal");
        docPDF.text(`Chegada: ${chegada}`, 22, y + 5);
        docPDF.text(`Saída: ${saida}`, 105, y + 5);

        y += 15;
        docPDF.setFillColor(230, 235, 245);
        docPDF.rect(20, y, 170, 7, 'F');
        docPDF.setFont("helvetica", "bold");
        docPDF.text("Serviços a realizar / realizados", 22, y + 5);

        y += 10;
        docPDF.setFont("helvetica", "normal");
        const descSplit = docPDF.splitTextToSize(
            `Equipamento: ${os.equipment || 'N/A'} (Marca: ${os.brand || '-'} / Mod: ${os.model || '-'})\nTipo: ${os.serviceNature || ''} - ${os.serviceArea || ''}\nDescrição: ${os.description || 'N/A'}`,
            165
        );
        docPDF.text(descSplit, 22, y);

        y += (descSplit.length * 5) + 8;
        docPDF.setFillColor(230, 235, 245);
        docPDF.rect(20, y, 170, 7, 'F');
        docPDF.setFont("helvetica", "bold");
        docPDF.text("VALOR TOTAL", 22, y + 5);

        const horasValor = os.valorHorasTotal ?? os.valorDasHoras ?? '0.00';
        const maoDeObra = os.laborValueManual ?? '0.00';
        y += 8;
        docPDF.setFont("helvetica", "normal");
        docPDF.text(`• Horas Trabalhadas: ${os.totalHoursText || os.totalHours || '0'}h (Valor Horas: ${horasValor})`, 22, y + 4);
        docPDF.text(`• Km / Combustível / Extras: ${os.valorKmTotal || '0.00'} / ${os.valorCombustivelTotal || '0.00'} / ${os.valorDespesasTotal || maoDeObra}`, 22, y + 10);
        docPDF.setFont("helvetica", "bold");
        docPDF.text(`• TOTAL GERAL: ${os.totalValue || '0.00'}`, 22, y + 18);

        y += 28;
        docPDF.setLineWidth(0.2);
        docPDF.line(20, y + 15, 90, y + 15);
        docPDF.line(120, y + 15, 190, y + 15);
        docPDF.setFontSize(8);
        docPDF.text("NOME CLIENTE / RESPONSÁVEL", 35, y + 20);
        docPDF.text("ASSINATURA TÉCNICO RESPONSÁVEL", 128, y + 20);

        adicionarImagemSegura(docPDF, customerSignature, 30, y - 5, 50, 18);
        adicionarImagemSegura(docPDF, os.technicianSignature, 130, y - 5, 50, 18);

        const pdfBlob = docPDF.output('blob');
        const fileName = `Relatorio_RG_${osId.substring(0, 6)}.pdf`;
        const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });

        if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
            try {
                await navigator.share({
                    title: 'Relatório Técnico - RG Soluções',
                    text: `Segue o relatório técnico referente ao equipamento ${os.equipment || ''}.`,
                    files: [pdfFile],
                });
                return;
            } catch (error) {
                if (error && error.name === 'AbortError') return;
            }
        }

        const pdfUrl = URL.createObjectURL(pdfBlob);
        const downloadLink = document.createElement('a');
        downloadLink.href = pdfUrl;
        downloadLink.download = fileName;
        document.body.appendChild(downloadLink);
        downloadLink.click();
        document.body.removeChild(downloadLink);
        setTimeout(() => URL.revokeObjectURL(pdfUrl), 5000);
    } catch (error) {
        console.error("Erro ao gerar o relatório PDF:", error);
        alert(`Ocorreu um erro ao processar o relatório: ${error.message || error}`);
    }
};

btnFilter?.addEventListener('click', () => {
    const start = document.getElementById('filter-start')?.value || null;
    const end = document.getElementById('filter-end')?.value || null;
    loadHistory(start, end);
});

onAuthStateChanged(auth, async (user) => {
    currentUser = user || null;
    if (!currentUser) {
        if (historyListDiv) historyListDiv.innerHTML = "<p>Sessão não autenticada.</p>";
        return;
    }
    await carregarClientesMapa();
    await loadHistory();
});
