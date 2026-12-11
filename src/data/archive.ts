import type { Text } from "../../shared/types";

/**
 * The seven cases of the grandfather's archive. Only the first is playable in this build;
 * the others are shown as sealed pages ("coming soon"). Every line here is checked against
 * the sources listed in docs/RESEARCH.md; nothing dramatized is stated as fact.
 */
export interface ArchiveCase {
  id: string;
  number: string;
  title: Text;
  when: Text;
  hook: Text;
  image: string;
  credit: string;
  open: boolean;
}

export const ARCHIVE: ArchiveCase[] = [
  {
    id: "c1",
    number: "01",
    title: { ar: "سرقة مقابر الملوك", en: "The Royal Tomb Robberies" },
    when: { ar: "طيبة · السنة 16 من حكم رمسيس التاسع", en: "Thebes · Year 16 of Ramesses IX" },
    hook: { ar: "لجنة بتفتّش مقابر الملوك... وحجّار عنده سر.", en: "A commission inspects the royal tombs... and a stonemason keeps a secret." },
    image: "/media/cases/c1.jpg",
    credit: "Abbott Papyrus, British Museum EA 10221 · photo Captmondo, CC BY-SA 2.5",
    open: true,
  },
  {
    id: "c2",
    number: "02",
    title: { ar: "أول إضراب في التاريخ", en: "The First Recorded Workers' Strike" },
    when: { ar: "دير المدينة · السنة 29 من حكم رمسيس التالت", en: "Deir el-Medina · Year 29 of Ramesses III" },
    hook: { ar: "عمال مقابر الملوك بطّلوا الشغل وقالوا: إحنا جعانين.", en: "The royal tomb builders stopped work: “We are hungry.”" },
    image: "/media/cases/c2.jpg",
    credit: "Strike Papyrus, Museo Egizio, Turin, Cat. 1880 · CC0",
    open: false,
  },
  {
    id: "c3",
    number: "03",
    title: { ar: "مؤامرة الحريم", en: "The Harem Conspiracy" },
    when: { ar: "طيبة · أواخر حكم رمسيس التالت", en: "Thebes · Late reign of Ramesses III" },
    hook: { ar: "مؤامرة من جوه القصر، والهدف هو الملك نفسه.", en: "A plot from inside the palace, against the king himself." },
    image: "/media/cases/c3.jpg",
    credit: "Judicial Papyrus of Turin, Museo Egizio · photo Khruner, CC BY-SA 4.0",
    open: false,
  },
  {
    id: "c4",
    number: "04",
    title: { ar: "قضية زننزا", en: "The Zannanza Affair" },
    when: { ar: "مصر وبلاد الحيثيين · القرن 14 قبل الميلاد", en: "Egypt and Hatti · 14th century BC" },
    hook: { ar: "ملكة أرملة بعتت لملك الحيثيين... والأمير اللي بعته مات في الطريق.", en: "A widowed queen wrote to the Hittite king... and the prince he sent died on the way." },
    image: "/media/cases/c4.jpg",
    credit: "Deeds of Suppiluliuma I, Istanbul Archaeology Museums · photo Osama Shukir Muhammed Amin, CC BY-SA 4.0",
    open: false,
  },
  {
    id: "c5",
    number: "05",
    title: { ar: "آخر يوم في حياة شجر الدر", en: "The Last Day of Shajar al-Durr" },
    when: { ar: "القاهرة · 1257", en: "Cairo · 1257" },
    hook: { ar: "آخر أيام الست الوحيدة اللي حكمت مصر في العصر الإسلامي.", en: "The last days of the only woman to rule Egypt as sultan." },
    image: "/media/cases/c5.jpg",
    credit: "Mausoleum of Shajar al-Durr, Cairo · photo R Prazeres, CC BY-SA 4.0",
    open: false,
  },
  {
    id: "c6",
    number: "06",
    title: { ar: "خبيئة المومياوات الملكية", en: "The Royal Mummies Cache" },
    when: { ar: "الدير البحري · 1881", en: "Deir el-Bahari · 1881" },
    hook: { ar: "عيلة عرفت مخبا الملوك... وسكتت سنين.", en: "A family found where the kings were hidden... and kept quiet for years." },
    image: "/media/cases/c6.jpg",
    credit: "Mouth of the Royal Cache shaft, Deir el-Bahari, 1881 · photo E. L. Wilson, public domain",
    open: false,
  },
  {
    id: "c7",
    number: "07",
    title: { ar: "سرقة زهرة الخشخاش", en: "The Missing Poppy Flowers" },
    when: { ar: "القاهرة · 2010", en: "Cairo · 2010" },
    hook: { ar: "لوحة لفان جوخ اتقطعت من البرواز... ولسه مختفية.", en: "A Van Gogh cut from its frame... and still missing." },
    image: "/media/cases/c7.jpg",
    credit: "Vincent van Gogh, Poppy Flowers · public domain",
    open: false,
  },
];
