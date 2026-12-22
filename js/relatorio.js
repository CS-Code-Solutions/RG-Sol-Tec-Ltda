import { auth, db } from './firebase-config.js?v=3.9';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { collection, getDocs, query, where } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const historyListDiv = document.getElementById('history-list');
const filtroCliente = document.getElementById('filtro-cliente');
const filtroDataInicio = document.getElementById('filtro-data-inicio');
const filtroDataFim = document.getElementById('filtro-data-fim');
const btnFiltrar = document.getElementById('btn-filtrar');
const btnLimpar = document.getElementById('btn-limpar');

let currentUser = null;
let todasAsOrdens = [];

async function carregarClientesFiltro() {
    if (!filtroCliente || !currentUser) return;
    try {
        const q = query(collection(db, "clients"), where("ownerId", "==", currentUser.uid));
        const querySnapshot = await getDocs(q);
        filtroCliente.innerHTML = '<option value="">Todos os clientes</option>';
        querySnapshot.forEach((docSnap) => {
            const client = docSnap.data();
            const option = document.createElement('option');
            option.value = docSnap.id;
            option.textContent = client.name || client.razaoSocial;
            filtroCliente.appendChild(option);
        });
    } catch (error) {
        console.error("Erro ao carregar clientes para o filtro:", error);
    }
}

async function carregarHistorico() {
    if (!currentUser || !historyListDiv) return;
    try {
        const q = query(collection(db, "service_orders"), where("ownerId", "==", currentUser.uid));
        const querySnapshot = await getDocs(q);
        todasAsOrdens = [];

        querySnapshot.forEach((documento) => {
            todasAsOrdens.push({
                id: documento.id,
                ...documento.data()
            });
        });

        renderizarLista(todasAsOrdens);
    } catch (error) {
        console.error("Erro ao carregar histórico:", error);
        historyListDiv.innerHTML = `<p>Erro ao carregar o histórico (${error?.code || 'desconhecido'}).</p>`;
    }
}

function renderizarLista(dados) {
    if (!historyListDiv) return;
    if (dados.length === 0) {
        historyListDiv.innerHTML = "<p>Nenhuma Ordem de Serviço encontrada com estes filtros.</p>";
        return;
    }

    let html = "<ul style='list-style: none; padding: 0;'>";
    dados.forEach((os) => {
        const dataRef = os.startTime || os.timeStartManha || os.timeStart || 'N/A';
        html += `
            <li style="background: #fff; margin-bottom: 12px; padding: 15px; border-radius: 6px; border: 1px solid #ddd; box-shadow: 0 2px 4px rgba(0,0,0,0.05);">
                <strong>Cliente:</strong> ${os.clientName || 'N/A'}<br>
                <strong>Equipamento:</strong> ${os.equipment || 'N/A'} (${os.brand || ''} ${os.model || ''})<br>
                <strong>Tipo:</strong> ${os.serviceNature || ''} - ${os.serviceArea || ''}<br>
                <strong>Data/Início:</strong> ${dataRef}<br>
                <strong>Total de Horas:</strong> ${os.totalHoursText || os.totalHours || '0'}h (Valor Horas: ${os.valorHorasTotal ?? os.valorDasHoras ?? '0.00'}€)<br>
                <strong>Mão de Obra Manual:</strong> ${os.laborValueManual || '0.00'}€<br>
                <strong>Valor Total:</strong> <span style="color: #28a745; font-weight: bold;">${os.totalValue || '0.00'}€</span><br><br>
                <button type="button" onclick="gerarEEnviarRelatorio('${os.id}')" style="background: #28a745; color: white; border: none; padding: 8px 12px; cursor: pointer; border-radius: 4px;">
                    📄 Gerar e Partilhar Relatório
                </button>
            </li>
        `;
    });
    html += "</ul>";
    historyListDiv.innerHTML = html;
}

btnFiltrar?.addEventListener('click', () => {
    const clienteSelecionado = filtroCliente?.value || '';
    const dataInicio = filtroDataInicio?.value || '';
    const dataFim = filtroDataFim?.value || '';

    const filtradas = todasAsOrdens.filter(os => {
        if (clienteSelecionado && os.clientId !== clienteSelecionado) return false;
        const dataRef = os.startTime || os.timeStartManha || os.timeStart || '';
        if (dataRef) {
            const dataOS = dataRef.split('T')[0];
            if (dataInicio && dataOS < dataInicio) return false;
            if (dataFim && dataOS > dataFim) return false;
        }
        return true;
    });

    renderizarLista(filtradas);
});

btnLimpar?.addEventListener('click', () => {
    if (filtroCliente) filtroCliente.value = "";
    if (filtroDataInicio) filtroDataInicio.value = "";
    if (filtroDataFim) filtroDataFim.value = "";
    renderizarLista(todasAsOrdens);
});

async function gerarEEnviarRelatorio(osId) {
    try {
        const data = todasAsOrdens.find(item => item.id === osId);
        if (!data) {
            alert("Ordem de Serviço não encontrada!");
            return;
        }

        const { jsPDF } = window.jspdf;
        const docPDF = new jsPDF();

        docPDF.setFont("helvetica", "bold");
        docPDF.setFontSize(16);
        docPDF.text("Relatório de Assistência Técnica", 20, 20);

        docPDF.setFontSize(11);
        docPDF.setFont("helvetica", "normal");
        docPDF.text(`Cliente: ${data.clientName || 'N/A'}`, 20, 32);
        docPDF.text(`Equipamento: ${data.equipment || 'N/A'} (Marca: ${data.brand || '-'} / Mod: ${data.model || '-'})`, 20, 40);
        docPDF.text(`Tipo de Serviço: ${data.serviceNature || ''} - ${data.serviceArea || ''}`, 20, 48);
        docPDF.text(`Manutentor: ${data.technicianName || 'N/A'}`, 20, 56);
        docPDF.text(`Início: ${data.startTime || data.timeStartManha || '-'} | Fim: ${data.endTime || data.timeEndTarde || '-'}`, 20, 64);

        docPDF.setFont("helvetica", "bold");
        docPDF.text("Descrição do Serviço:", 20, 76);
        docPDF.setFont("helvetica", "normal");

        const splitDescription = docPDF.splitTextToSize(data.description || 'Sem descrição', 170);
        docPDF.text(splitDescription, 20, 84);

        let posY = 95 + (splitDescription.length * 5);
        const horasValor = data.valorHorasTotal ?? data.valorDasHoras ?? '0.00';

        docPDF.setFont("helvetica", "bold");
        docPDF.text("Resumo Financeiro:", 20, posY);
        docPDF.setFont("helvetica", "normal");
        docPDF.text(`- Horas Trabalhadas: ${data.totalHoursText || data.totalHours || '0'}h (Valor Horas: ${horasValor}€)`, 20, posY + 8);
        docPDF.text(`- Mão de Obra Manual: ${data.laborValueManual || '0.00'}€`, 20, posY + 16);
        docPDF.setFont("helvetica", "bold");
        docPDF.text(`- Valor Total a Pagar: ${data.totalValue || '0.00'}€`, 20, posY + 24);

        posY += 38;

        if (data.technicianSignature) {
            docPDF.addImage(data.technicianSignature, 'PNG', 20, posY, 60, 25);
            docPDF.text("Assinatura Manutentor", 20, posY + 30);
        }

        if (data.customerSignature) {
            docPDF.addImage(data.customerSignature, 'PNG', 120, posY, 60, 25);
            docPDF.text("Assinatura Cliente", 120, posY + 30);
        }

        const pdfBlob = docPDF.output('blob');
        const fileName = `Relatorio_OS_${osId}.pdf`;
        const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });

        if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
            try {
                await navigator.share({
                    title: 'Relatório de Assistência Técnica',
                    text: `Segue o relatório técnico referente ao equipamento ${data.equipment}.`,
                    files: [pdfFile],
                });
                return;
            } catch (error) {
                if (error && error.name !== 'AbortError') {
                    console.error("Erro na partilha:", error);
                } else {
                    return;
                }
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
        console.error("Erro ao gerar o relatório:", error);
        alert("Ocorreu um erro ao processar o relatório.");
    }
}

window.gerarEEnviarRelatorio = gerarEEnviarRelatorio;

onAuthStateChanged(auth, async (user) => {
    currentUser = user || null;
    if (!currentUser) return;
    await carregarClientesFiltro();
    await carregarHistorico();
});
