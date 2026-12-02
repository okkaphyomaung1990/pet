import {products, options, price} from './catalog.js';

const get = id => document.getElementById(id);
const format = (amount,currency) => price({amount,currency});
let catalog = options;
let canCheckout = false;
let bag = [];
try { bag = JSON.parse(localStorage.getItem('kindred-paws-bag') ?? '[]'); if (!Array.isArray(bag)) bag = []; } catch {}
let selected;
let thumbnail;
const custom = get('customize');
const customForm = get('custom-form');
const bagDialog = get('bag');
const film = get('film');
const video = film.querySelector('video');

async function api(path,body) {
  const multipart = body instanceof FormData;
  const response = await fetch('/api/' + path,body === undefined ? {} : {
    method:'POST',headers:multipart ? {} : {'content-type':'application/json'},
    body:multipart ? body : JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Please try again.');
  return data;
}
function saleOptions(productId) {
  return catalog.filter(option => option.productId === productId && option.available);
}
function renderCatalog() {
  get('products').replaceChildren(...products.map(product => {
    const article = document.createElement('article');
    article.className = 'card';
    article.innerHTML = '<img loading="lazy" src="/media/' + product.image + '.webp" alt="Illustrative sample for ' + product.name + '"><div class="card-body"><h3>' + product.name + '</h3><p>' + product.description + '</p><div class="card-bottom"><strong></strong><button class="button primary">Customize</button></div></div>';
    const available = saleOptions(product.id).sort((a,b) => a.amount-b.amount);
    article.querySelector('strong').textContent = available.length ? 'From ' + price(available[0]) : 'Unavailable';
    const button = article.querySelector('button');
    button.disabled = !available.length;
    button.addEventListener('click', () => {
      selected = product;
      customForm.reset();
      customForm.querySelector('.form-status').textContent = '';
      get('thumb').hidden = true;
      get('custom-title').textContent = selected.name;
      customForm.elements.size.replaceChildren(...saleOptions(selected.id).map(option => new Option(option.size,option.id)));
      updatePrice();
      custom.showModal();
    });
    return article;
  }));
}
function updatePrice() {
  const option = catalog.find(entry => entry.id === customForm.elements.size.value);
  get('custom-price').textContent = option ? price(option) : '';
}
function renderBag() {
  get('count').textContent = bag.length;
  const rows = bag.map(item => {
    const row = document.createElement('div');
    row.className = 'row';
    const option = catalog.find(entry => entry.id === item.optionId);
    const details = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = option ? option.name + ' · ' + item.name : item.name;
    const caption = document.createElement('div');
    caption.textContent = option ? option.size + ' · ' + (option.available ? price(option) : 'Unavailable') : 'Unavailable';
    details.append(title,caption);
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => {
      bag = bag.filter(entry => entry.id !== item.id);
      saveBag();
    });
    row.append(details,remove);
    return row;
  });
  get('bag-items').replaceChildren(...rows);
  if (!bag.length) get('bag-items').textContent = 'Your bag is empty. Pick a portrait to get started.';
  get('bag-checkout').hidden = !bag.length;
  const selectedOptions = bag.map(item => catalog.find(entry => entry.id === item.optionId));
  const valid = selectedOptions.every(option => option?.available);
  const currencies = new Set(selectedOptions.filter(Boolean).map(option => option.currency));
  get('subtotal').textContent = valid && currencies.size === 1 ? 'Subtotal · ' + format(selectedOptions.reduce((sum,option) => sum+option.amount,0),selectedOptions[0].currency) : 'Subtotal available at checkout';
  get('checkout').disabled = !canCheckout || !valid;
  get('checkout-status').textContent = canCheckout ? (valid ? '' : 'Remove unavailable items to continue.') : 'Shopify checkout is awaiting store setup.';
}
function saveBag() {
  try { localStorage.setItem('kindred-paws-bag',JSON.stringify(bag)); } catch {}
  renderBag();
}
for (const dialog of [custom,bagDialog,film]) {
  dialog.querySelector('.close').addEventListener('click',() => dialog.close());
  dialog.addEventListener('click',event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
}
custom.addEventListener('close',() => {if (thumbnail) URL.revokeObjectURL(thumbnail);});
get('open-bag').addEventListener('click',() => {renderBag();bagDialog.showModal();});
customForm.elements.size.addEventListener('change',updatePrice);
customForm.elements.photo.addEventListener('change',event => {
  if (thumbnail) URL.revokeObjectURL(thumbnail);
  const file = event.target.files[0];
  const img = get('thumb');
  img.hidden = !file;
  if (file) { thumbnail = URL.createObjectURL(file); img.src = thumbnail; }
});
customForm.addEventListener('submit',async event => {
  event.preventDefault();
  const status = customForm.querySelector('.form-status');
  if (bag.length >= 10) {status.textContent = 'Your bag can hold up to ten portraits.';return;}
  const form = new FormData(customForm);
  if (form.get('photo').size > 8_388_608) {status.textContent = 'Choose a photo under 8 MB.';return;}
  form.set('option',form.get('size'));
  const button = customForm.querySelector('button[type=submit],button:not([type])');
  button.disabled = true;
  status.textContent = 'Uploading your photo…';
  try {
    const {id} = await api('commissions',form);
    bag.push({id,optionId:form.get('option'),name:form.get('name').trim()});
    saveBag();
    if (custom.open) {custom.close();bagDialog.showModal();}
  } catch (error) {status.textContent = error.message;}
  finally {button.disabled = false;}
});
get('checkout').addEventListener('click',async event => {
  const button = event.currentTarget;
  button.disabled = true;
  get('checkout-status').textContent = 'Preparing secure checkout…';
  try {
    const {url} = await api('checkout',{ids:bag.map(item => item.id)});
    location.assign(url);
  } catch (error) {
    get('checkout-status').textContent = error.message;
    button.disabled = false;
  }
});
get('lead').addEventListener('submit',async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  const status = form.querySelector('.form-status');
  button.disabled = true;
  status.textContent = 'Signing you up…';
  try {
    await api('leads',{email:form.elements.email.value});
    form.reset();
    status.textContent = 'You’re on the studio list. Thank you!';
  } catch (error) {status.textContent = error.message;}
  finally {button.disabled = false;}
});
const filmTitles = {studio:'For the love of your pet',photo:'How to choose your pet photo'};
document.querySelectorAll('[data-film]').forEach(button => button.addEventListener('click',() => {
  const key = button.dataset.film;
  get('film-title').textContent = filmTitles[key];
  video.src = '/media/' + key + '.mp4';
  film.showModal();
  void video.play().catch(() => {});
}));
film.addEventListener('close',() => video.pause());
renderCatalog();
renderBag();
api('catalog').then(data => {
  catalog = data.options;
  canCheckout = data.checkoutEnabled;
  renderCatalog();
  renderBag();
}).catch(() => {get('catalog-status').textContent = 'Live pricing is temporarily unavailable.';});
