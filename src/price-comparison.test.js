import test from 'node:test';
import assert from 'node:assert/strict';
import {comparisonTotals, validComparisonPrice, comparisonGroupTotals, comparisonRanking, migrateComparisonRows, normalizeComparisonGroups, validComparisonGroups} from './price-comparison.js';
test('comparison adds and subtracts named purchase candidates',()=>assert.deepEqual(comparisonTotals([{name:'상품',price:'12000',operation:'+'},{name:'배송비',price:'3000',operation:'+'},{name:'할인',price:'2000',operation:'-'}]),{added:15000,subtracted:2000,total:13000}));
test('comparison supports empty amounts and negative final balances',()=>assert.deepEqual(comparisonTotals([{price:'',operation:'+'},{price:'1000',operation:'-'}]),{added:0,subtracted:1000,total:-1000}));
test('invalid comparison prices cannot affect results or be persisted',()=>{
  for(const value of ['-1','1.5','abc','1000000000000'])assert.equal(validComparisonPrice(value),false);
  assert.deepEqual(comparisonTotals([{price:'abc',operation:'+'},{price:'500',operation:'+'}]),{added:500,subtracted:0,total:500});
});

test('bundle shipping is added once after row additions and deductions',()=>{
  assert.deepEqual(comparisonGroupTotals({shipping:'2500',rows:[{price:'10000',operation:'+'},{price:'3000',operation:'+'},{price:'2000',operation:'-'}]}),{added:13000,subtracted:2000,subtotal:11000,shipping:2500,total:13500});
});
test('comparison ranks populated valid groups without treating blank options as free',()=>{
  const group=(id,price,shipping='')=>({id,name:id,shipping,rows:[{id:id+'row',name:'',price,operation:'+'}]});
  assert.deepEqual(comparisonRanking([group('a','10000','2000'),group('b','13000'),group('blank',''),group('invalid','abc')]),{count:2,lowest:12000});
});
test('legacy calculation rows migrate with their names prices and minus signs intact',()=>{
  const rows=[{id:'old',name:'할인',price:'3000',operation:'-'}];
  const groups=migrateComparisonRows(rows,()=> 'group');
  assert.deepEqual(groups,[{id:'group',name:'묶음 1',shipping:'',rows}]);
  groups[0].rows[0].name='changed';assert.equal(rows[0].name,'할인');
});

test('a named product without a price is not a cheapest-price candidate',()=>{
  const group={id:'pending',name:'대기',shipping:'',rows:[{id:'row',name:'가격 미입력 상품',price:'',operation:'+'}]};
  assert.deepEqual(comparisonRanking([group]),{count:0,lowest:null});
});

test('item quantities multiply unit prices and bundle shipping is charged once',()=>{
  assert.equal(comparisonGroupTotals({shipping:'2500',rows:[{price:'10000',quantity:'3'},{price:'500',quantity:'2'}]}).total,33500);
});
test('old plus and minus rows migrate to quantities without changing the total',()=>{
  const original=[{id:'g',name:'비교',shipping:'1000',rows:[{id:'a',name:'상품',price:'10000',operation:'+'},{id:'b',name:'할인',price:'2000',operation:'-'}]}];
  const result=normalizeComparisonGroups(original);
  assert.equal(result[0].subgroups[0].rows[0].quantity,'1');
  assert.equal(result[0].subgroups[0].rows[1].price,'-2000');
  assert.equal(result[0].subgroups[0].rows[1].operation,undefined);
  assert.equal(comparisonGroupTotals(result[0]).total,comparisonGroupTotals(original[0]).total);
  assert.equal(validComparisonGroups(result),true);
  assert.equal(original[0].rows[1].operation,'-');
});
test('blank quantities do not win comparisons and invalid quantities cannot be saved',()=>{
  const group={id:'g',name:'비교',shipping:'',rows:[{id:'a',name:'상품',price:'1000',quantity:''}]};
  assert.equal(comparisonRanking([group]).lowest,null);
  for(const quantity of ['-1','1.5','abc','1000000'])assert.equal(validComparisonGroups([{...group,rows:[{...group.rows[0],quantity}]}]),false);
});

test('nested bundles sum item quantities and each child shipping exactly once',()=>{
  const group={id:'parent',name:'옵션 A',subgroups:[
    {id:'one',name:'판매처 1',shipping:'2500',rows:[{id:'a',name:'상품 A',price:'10000',quantity:'2'}]},
    {id:'two',name:'판매처 2',shipping:'3000',rows:[{id:'b',name:'상품 B',price:'5000',quantity:'3'}]}
  ]};
  const values=comparisonGroupTotals(group);
  assert.equal(values.subtotal,35000);
  assert.equal(values.shipping,5500);
  assert.equal(values.total,40500);
  assert.equal(validComparisonGroups([group]),true);
});
test('flat groups migrate into one child without changing names quantities shipping or total',()=>{
  const group={id:'parent',name:'직구 A',shipping:'3500',rows:[{id:'a',name:'상품',price:'7000',quantity:'3'}]};
  const result=normalizeComparisonGroups([group])[0];
  assert.equal(result.name,'직구 A');
  assert.equal(result.subgroups.length,1);
  assert.equal(result.subgroups[0].shipping,'3500');
  assert.deepEqual(result.subgroups[0].rows,group.rows);
  assert.equal(comparisonGroupTotals(result).total,comparisonGroupTotals(group).total);
  assert.deepEqual(normalizeComparisonGroups([result]),[result]);
});
test('unpriced populated children prevent a parent from being ranked cheapest',()=>{
  const parent={id:'p',name:'A',subgroups:[{id:'a',name:'정상',shipping:'',rows:[{id:'one',name:'상품',price:'1000',quantity:'1'}]},{id:'b',name:'미입력',shipping:'',rows:[{id:'two',name:'상품',price:'',quantity:'1'}]}]};
  assert.equal(comparisonRanking([parent]).lowest,null);
});

test('table and subgroup memos survive normalization without affecting rankings', () => {
  const child = {id: 'child', name: '', shipping: '', rows: [], memo: '내부 메모'};
  const group = {id: 'table', name: '', memo: '테이블 메모\n두 번째 줄', subgroups: [child]};
  const normalized = normalizeComparisonGroups([group]);
  assert.deepEqual(normalized, [group]);
  assert.equal(validComparisonGroups(normalized), true);
  assert.equal(validComparisonGroups([{...group, memo: 42}]), false);
  assert.equal(validComparisonGroups([{...group, subgroups: [{...child, memo: null}]}]), false);
  assert.deepEqual(comparisonRanking(normalized), {count: 0, lowest: null});
});
