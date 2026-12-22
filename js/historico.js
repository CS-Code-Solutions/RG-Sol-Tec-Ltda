import { db } from './firebase-config.js';
import { collection, getDocs, query, orderBy } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const historyListDiv = document.getElementById('history-list');
const btnFilter = document.getElementById('btn-filter');

let allOrders = [];
let clientsMap = {};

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
    try {
        const querySnapshot = await getDocs(collection(db, "clients"));
        clientsMap = {};
        querySnapshot.forEach((docSnap) => {
            clientsMap[docSnap.id] = docSnap.data();
        });
    } catch (error) {
        console.error("Erro ao carregar mapa de clientes:", error);
    }
}

async function loadHistory(startDate = null, endDate = null) {
    try {
        const q = query(collection(db, "service_orders"), orderBy("createdAt", "desc"));
        const querySnapshot = await getDocs(q);

        historyListDiv.innerHTML = "";
        allOrders = [];

        if (querySnapshot.empty) {
            historyListDiv.innerHTML = "<p>Nenhuma Ordem de Serviço registada.</p>";
            return;
        }

        let html = "";
        querySnapshot.forEach((docSnap) => {
            const os = { id: docSnap.id, ...docSnap.data() };
            allOrders.push(os);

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

            html += `
                <div style="background: #fff; margin-bottom: 15px; padding: 15px; border-radius: 6px; border: 1px solid #ddd; box-shadow: 0 2px 4px rgba(0,0,0,0.05);">
                    <h3 style="margin: 0 0 10px 0; color: #007BFF;">Cliente: ${clientName}</h3>
                    <p style="margin: 4px 0;"><strong>Equipamento:</strong> ${os.equipment || 'N/A'} (Marca: ${os.brand || '-'} / Mod: ${os.model || '-'})</p>
                    <p style="margin: 4px 0;"><strong>Tipo:</strong> ${os.serviceNature || ''} / ${os.serviceArea || ''}</p>
                    <p style="margin: 4px 0;"><strong>Manutentor:</strong> ${os.technicianName || 'N/A'}</p>
                    <p style="margin: 4px 0; font-size: 13px; color: #666;">
                        <strong>Início:</strong> ${dataInicio} | <strong>Fim:</strong> ${dataFim}
                    </p>
                    <p style="margin: 4px 0; font-size: 13px; color: #444;">
                        <strong>Horas:</strong> ${os.totalHoursText || os.totalHours || '0'}h (${horasValor}) | <strong>Mão de Obra:</strong> ${maoDeObra}
                    </p>
                    <p style="margin: 4px 0; font-size: 14px;">
                        <strong>Valor Total:</strong> <span style="color: #28a745; font-weight: bold;">${os.totalValue || '0.00'}</span>
                    </p>
                    <div style="margin-top: 12px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap;">
                        <span style="font-size: 12px; background: #e2e8f0; padding: 4px 8px; border-radius: 4px;">Assinaturas OK</span>
                        <button type="button" onclick="gerarEPartilharPDF('${os.id}')" style="background: #28a745; color: white; border: none; padding: 8px 14px; cursor: pointer; border-radius: 4px; font-size: 13px; font-weight: bold;">
                            📄 Gerar Relatório Modelo RG
                        </button>
                    </div>
                </div>
            `;
        });

        historyListDiv.innerHTML = html || "<p>Nenhuma O.S. encontrada para o intervalo de datas selecionado.</p>";
    } catch (error) {
        console.error("Erro ao carregar histórico:", error);
        historyListDiv.innerHTML = "<p>Erro ao carregar os dados do histórico.</p>";
    }
}

window.gerarEPartilharPDF = async function(osId) {
    try {
        const os = allOrders.find(item => item.id === osId);
        if (!os) {
            alert("Ordem de Serviço não encontrada!");
            return;
        }

        if (!window.jspdf || !window.jspdf.jsPDF) {
            throw new Error("Biblioteca jsPDF não carregada na página.");
        }

        const clientInfo = clientsMap[os.clientId] || {};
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

        adicionarImagemSegura(docPDF, os.customerSignature, 30, y - 5, 50, 18);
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

window.addEventListener('DOMContentLoaded', async () => {
    await carregarClientesMapa();
    await loadHistory();
});
