import { auth, db } from './firebase-config.js?v=3.9';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { collection, addDoc, getDocs, query, where } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const form = document.getElementById('client-form');
let currentUser = null;

function escapeHtml(value = '') {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

if (form) {
    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!currentUser) {
            alert('Sessão expirada. Faça login novamente.');
            return;
        }

        const name = document.getElementById('name').value.trim();
        const documentField = document.getElementById('document').value.trim();
        const address = document.getElementById('address').value.trim();
        const phone = document.getElementById('phone').value.trim();
        const email = document.getElementById('email').value.trim();

        try {
            await addDoc(collection(db, "clients"), {
                ownerId: currentUser.uid,
                name,
                document: documentField,
                address,
                phone,
                email,
                createdAt: new Date()
            });

            alert('Cliente cadastrado com sucesso!');
            form.reset();
            await carregarClientes();
        } catch (error) {
            console.error("Erro ao salvar cliente:", error);
            alert('Erro ao cadastrar cliente. Verifique a consola.');
        }
    });
}

async function carregarClientes() {
    const listDiv = document.getElementById('clients-list');
    if (!listDiv || !currentUser) return;

    try {
        const q = query(collection(db, "clients"), where("ownerId", "==", currentUser.uid));
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            listDiv.innerHTML = '<p>Nenhum cliente registado.</p>';
            return;
        }

        let html = '<ul style="list-style: none; padding: 0;">';
        querySnapshot.forEach((docSnap) => {
            const client = docSnap.data();
            html += `<li style="background: #fff; padding: 10px; margin-bottom: 8px; border: 1px solid #ddd; border-radius: 4px;">
                <strong>${escapeHtml(client.name || client.razaoSocial || 'Sem nome')}</strong><br>
                <small>Doc: ${escapeHtml(client.document || client.cnpj || '-')} | Tel: ${escapeHtml(client.phone || '-')}</small>
            </li>`;
        });
        html += '</ul>';
        listDiv.innerHTML = html;
    } catch (error) {
        console.error("Erro ao carregar clientes:", error);
        listDiv.innerHTML = '<p>Erro ao carregar a lista de clientes.</p>';
    }
}

onAuthStateChanged(auth, async (user) => {
    currentUser = user || null;
    if (!currentUser) {
        const listDiv = document.getElementById('clients-list');
        if (listDiv) listDiv.innerHTML = '<p>Autenticação necessária para listar clientes.</p>';
        return;
    }
    await carregarClientes();
});
