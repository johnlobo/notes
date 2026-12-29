import sanitizeHtml from 'sanitize-html';
const tableCell=(tagName:string,attrs:Record<string,string>)=>{
 const attribs={...attrs};
 if(attribs.colwidth){const widths=attribs.colwidth.split(',');if(widths.length>20||widths.some(width=>!/^\d+$/.test(width)||Number(width)>2000))delete attribs.colwidth;}
 return {tagName,attribs};
};
export const NOTE_TAGS = ['p','br','div','span','h1','h2','h3','h4','strong','b','em','i','u','s','strike','blockquote','pre','code','ul','ol','li','a','img','hr','table','thead','tbody','tr','th','td','input','label'];
export function cleanHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: NOTE_TAGS,
    allowedAttributes: { a: ['href','title','target','rel'], img: ['src','alt','title','width','height'], ol: ['start'], li: ['data-type','data-checked'], ul: ['data-type'], input: ['type','checked','disabled'], td: ['colspan','rowspan','colwidth'], th: ['colspan','rowspan','colwidth'] },
    allowedSchemes: ['http','https','mailto'],
    allowProtocolRelative: false,
    transformTags: {
      td: tableCell, th: tableCell,
      a: (tagName, attrs) => ({tagName, attribs:{...attrs, rel:'noopener noreferrer', target:'_blank'}}),
      img: (tagName, attrs) => {
        const attribs={...attrs};for(const key of ['width','height'])if(attribs[key]&&(!/^\d+$/.test(attribs[key])||Number(attribs[key])<1||Number(attribs[key])>2000))delete attribs[key];
        return {tagName,attribs:/^\/api\/attachments\/[a-z0-9-]+$/.test(attrs.src||'')?attribs:{alt:attrs.alt||'Imagen externa omitida'}};
      },
      input: (_tag, attrs) => ({tagName:'input', attribs:{type:'checkbox', disabled:'disabled', ...(Object.hasOwn(attrs,'checked') ? {checked:'checked'} : {})}}),
    },
  });
}
export function plainText(html: string): string { return sanitizeHtml(html, {allowedTags:[],allowedAttributes:{}}); }
