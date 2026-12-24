export const standardPrice = 2499;
export const sunglassesPrice = standardPrice;

export const kits = {
  standard: {label:'Clear-lens kit', price:standardPrice, model:'tactile-reader.glb'},
  sunglasses: {label:'Sunglasses kit', price:sunglassesPrice, model:'tactile-reader-sunglasses.glb'},
};

export const formatPrice = price => 'S$' + price.toLocaleString('en-SG');
