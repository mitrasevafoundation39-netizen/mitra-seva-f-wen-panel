/* Performance: पहले यहाँ ~3.7 MB की base64 images import होती थीं, जो login
   समेत हर page के JavaScript में जाती थीं (हर page धीमा खुलता था)।
   अब वही images public/trust/ में PNG files हैं और सिर्फ़ PDF बनाते समय
   browser उन्हें लोड करता है (फिर cache में रहती हैं)।
   Server पर (API route) PDF के लिए base64 सीधे helperfile/Images से import करें। */
const assetUrl = (path) =>
  (typeof window !== 'undefined' && window.location ? window.location.origin : '') + path;

const certificateImg = assetUrl('/trust/certificateFrame.png');
const headerImg = assetUrl('/trust/headerImg.png');
const logo = assetUrl('/trust/logo.png');

export const TrsutData={
    name:"मित्र सर्व समाज सेवा फाउंडेशन",
    cityState:"राजस्थान-गुजरात",
    address:"पता: ग्रीन चिल्ली के पास नयापुरा, बालोतरा - 344022 (राज.)",
    contact:"कार्यालय नं.+91 9571606199",
    contactPerson:"अजय सोलंकी",
    trustPresident:"भरत राजपुरोहित,अजय सोलंकी",
    frameImg:certificateImg,
    email:"",
    website:"",
    regNo:"U88900RJ2026NPL114876",
    logo:logo,
    RightLogo:null,
    headerImg:headerImg,
    topTitle:[
        "॥ ॐ जय श्री गणेशाय नमः ॥",
    ]
}

export const pdfColors={
bgColor:'#ffffff',
borderColor:'#0d5497',
headingColor:'#eb1e23',
schemeColor:'#1a0f5e',
infoLabelColor:'#EA1F25',
infoValueColor:'#1a0f5e',
filterLabelColor:'#8B0000',
filterValueColor:'#1a0f5e',
summaryColor:'#1a0f5e',
totalCountColor:'#d4af37',
programHeaderColor:'#1a0f5e',
programHeaderBorderColor:'#d4af37',
}