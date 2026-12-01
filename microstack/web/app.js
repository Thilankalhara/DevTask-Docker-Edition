const authPanel = document.querySelector('#auth-panel');
const authForm = document.querySelector('#auth-form');
const store = document.querySelector('#store');
const notice = document.querySelector('#notice');
const tokenKey = 'microstack-token';

function showNotice(message, success = false) {
  notice.textContent = message;
  notice.classList.toggle('success', success);
  notice.hidden = false;
}

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('content-type', 'application/json');
  const token = localStorage.getItem(tokenKey);
  if (token) headers.set('authorization', `Bearer ${token}`);
  const response = await fetch(`/api/${path}`, { ...options, headers });
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(body?.error || 'Request failed.');
  return { body, response };
}

function renderSession(signedIn) {
  authPanel.hidden = signedIn;
  store.hidden = !signedIn;
  document.querySelector('#logout').hidden = !signedIn;
}

function formatPrice(cents) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(cents / 100);
}

async function loadStore() {
  const [{ body: products }, { response: catalogResponse }] = await api('catalog/products');
  document.querySelector('#cache-status').textContent = `Redis cache · ${catalogResponse.headers.get('x-cache') || 'connected'}`;
  document.querySelector('#products').replaceChildren(...products.map((product) => {
    const card = document.createElement('article');
    card.className = 'product';
    const number = document.createElement('span');
    number.className = 'product-number';
    number.textContent = `ITEM / ${String(product.id).padStart(2, '0')}`;
    const title = document.createElement('h3');
    title.textContent = product.name;
    const description = document.createElement('p');
    description.textContent = product.description;
    const bottom = document.createElement('div');
    bottom.className = 'product-bottom';
    const price = document.createElement('span');
    price.className = 'price';
    price.textContent = formatPrice(product.price_cents);
    const stock = document.createElement('span');
    stock.className = 'stock';
    stock.textContent = `${product.stock} in stock`;
    const orderButton = document.createElement('button');
    orderButton.className = 'button button-primary';
    orderButton.textContent = 'Order';
    orderButton.disabled = product.stock < 1;
    orderButton.addEventListener('click', () => placeOrder(product.id));
    bottom.append(price, stock, orderButton);
    card.append(number, title, description, bottom);
    return card;
  }));
  const { body: orders } = await api('orders/orders');
  const orderContainer = document.querySelector('#orders');
  if (orders.length === 0) {
    orderContainer.innerHTML = '<p class="muted">No orders yet. Pick something from the catalog to get started.</p>';
    return;
  }
  orderContainer.replaceChildren(...orders.map((order) => {
    const row = document.createElement('article');
    row.className = 'order';
    const details = document.createElement('span');
    details.textContent = `${order.product_name} · quantity ${order.quantity}`;
    const metadata = document.createElement('small');
    metadata.textContent = `Order #${order.id} · ${new Date(order.created_at).toLocaleString()}`;
    const amount = document.createElement('strong');
    amount.textContent = formatPrice(order.unit_price_cents * order.quantity);
    const left = document.createElement('div');
    left.append(details, metadata);
    row.append(left, amount);
    return row;
  }));
}

authForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const mode = event.submitter?.dataset.mode || 'login';
  const submitButtons = [...authForm.querySelectorAll('button')];
  submitButtons.forEach((button) => { button.disabled = true; });
  try {
    const { body } = await api(`auth/${mode}`, {
      method: 'POST',
      body: JSON.stringify({
        email: document.querySelector('#email').value,
        password: document.querySelector('#password').value,
      }),
    });
    localStorage.setItem(tokenKey, body.token);
    renderSession(true);
    await loadStore();
    showNotice(`Signed in as ${body.user.email}.`, true);
  } catch (error) {
    showNotice(error.message);
  } finally {
    submitButtons.forEach((button) => { button.disabled = false; });
  }
});

async function placeOrder(productId) {
  try {
    const { body } = await api('orders/orders', {
      method: 'POST',
      body: JSON.stringify({ productId, quantity: 1 }),
    });
    await loadStore();
    showNotice(`Order #${body.id} placed.`, true);
  } catch (error) {
    showNotice(error.message);
  }
}

document.querySelector('#logout').addEventListener('click', () => {
  localStorage.removeItem(tokenKey);
  renderSession(false);
  showNotice('You have signed out.', true);
});

if (localStorage.getItem(tokenKey)) {
  renderSession(true);
  loadStore().catch((error) => {
    localStorage.removeItem(tokenKey);
    renderSession(false);
    showNotice(error.message);
  });
} else {
  renderSession(false);
}
