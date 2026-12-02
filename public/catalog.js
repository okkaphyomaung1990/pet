export const products = [
  {id:'oil', name:'The Classic Oil', description:'Rich color, soft highlights and visible brushwork.', image:'oil', base:149},
  {id:'watercolor', name:'The Soft Watercolor', description:'Soft washes on paper, with room for every whisker.', image:'watercolor', base:99},
  {id:'acrylic', name:'The Bold Acrylic', description:'Expressive color and striking texture on canvas.', image:'acrylic', base:129}
];
export const sizes = ['8 × 10 in', '12 × 16 in', '16 × 20 in'];
export const options = products.flatMap(product => sizes.map((size, index) => ({
  id: product.id + '-' + (index + 1), productId: product.id, name: product.name, size,
  amount: product.base + [0,50,100][index], currency: 'USD', available: true
})));
export const price = (option) => new Intl.NumberFormat('en-US', {style:'currency',currency:option.currency,maximumFractionDigits:2}).format(option.amount);
