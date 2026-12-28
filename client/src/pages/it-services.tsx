import Header from "@/components/header";
import { FileText, GraduationCap, MapPin, ArrowUpRight, ArrowRight, Monitor, School, Hospital, BookOpen } from "lucide-react";

const services = [
  {icon:FileText,title:"Professional Digital Services", price:25, detail:"Get a tailored CV and cover letter, a business profile or monthly document support.", href:"/services/digital",action:"Order a document",tone:"bg-teal-100 text-teal-900"},
  {icon:GraduationCap,title:"AI Training", price:15,detail:"Watch a worked example, practise on your phone and check your answers. Try the free sample before enrolling.",href:"/services/training",action:"Try a sample lesson",tone:"bg-violet-100 text-violet-900"},
  {icon:MapPin,title:"Diaspora Services", price:40,detail:"Compare supplier quotes, request a site visit in Liberia or follow a project from abroad.",href:"/services/diaspora",action:"Request local support",tone:"bg-amber-100 text-amber-900"}
];
const projects = [
  {icon:Monitor,title:"Websites & custom software",detail:"Plan your website or a digital workflow for your team."},
  {icon:School,title:"School ERP",detail:"Admissions, attendance, student IDs and supervised pickup."},
  {icon:BookOpen,title:"University ERP",detail:"Course registration, academic records and tuition billing."},
  {icon:Hospital,title:"Hospital ERP",detail:"Patient registration, appointments, laboratory and pharmacy workflows."}
];
export default function ITServicesPortal(){
  return <div className="min-h-screen bg-slate-50 text-slate-900">
    <Header/>
    <main className="pt-28 pb-28">
      <section id="services" className="max-w-7xl mx-auto px-5 sm:px-8 scroll-mt-32">
        <div className="rounded-3xl bg-gradient-to-r from-slate-950 via-slate-900 to-teal-900 text-white p-7 md:p-12 flex flex-wrap items-center justify-between gap-6">
          <div><p className="text-xs font-bold uppercase tracking-widest text-teal-200">TOTAG IT Services · Liberia</p>
          <h1 className="text-3xl md:text-5xl font-bold tracking-tight mt-4">Online services &amp; training</h1>
          <p className="text-slate-200 mt-4 max-w-xl">Choose a service below or open your workspace to continue a course, share documents and track requests.</p></div>
          <a href="/services/account" className="inline-flex items-center gap-3 bg-teal-200 text-slate-950 px-5 py-4 rounded-xl font-bold hover:bg-white">My workspace <ArrowRight size={19}/></a>
        </div>
        <div className="grid md:grid-cols-3 gap-5 my-6">
          {services.map(s=><a key={s.href} href={s.href} className="p-6 bg-white border border-slate-200 rounded-2xl flex flex-col shadow-sm hover:border-teal-600 hover:shadow-md">
            <div className="flex justify-between items-center gap-3"><span className={"rounded-xl p-3 "+s.tone}><s.icon size={26}/></span><span className="text-sm font-semibold">From US${s.price}</span></div>
            <h2 className="font-bold text-2xl tracking-tight mt-6">{s.title}</h2>
            <p className="mt-3 mb-6 text-slate-600 flex-1">{s.detail}</p>
            <span className="border-t pt-4 font-bold text-teal-800 flex justify-between">{s.action}<ArrowRight size={20}/></span>
          </a>)}
        </div>
        <section id="contact" className="scroll-mt-32 mt-14">
          <p className="text-xs tracking-widest uppercase text-teal-800 font-bold">Project inquiries</p>
          <h2 className="text-3xl font-bold mt-2">Software for your organisation</h2>
          <p className="mt-2 text-slate-600">Choose a project to email our team for a demonstration or quote.</p>
          <div className="grid sm:grid-cols-2 gap-4 my-6">{projects.map(p=><a key={p.title} href={"mailto:tis@totaggroup.com?subject="+encodeURIComponent("Project inquiry - "+p.title)} className="bg-white flex gap-4 rounded-xl border p-5 hover:border-teal-600">
            <p.icon className="text-teal-800 shrink-0"/><div className="flex-1"><h3 className="font-bold">{p.title}</h3><p className="mt-1 text-sm text-slate-600">{p.detail}</p></div><ArrowUpRight size={18}/></a>)}</div>
          <div className="flex flex-wrap gap-5 text-teal-800 font-semibold"><a href="mailto:tis@totaggroup.com">tis@totaggroup.com</a><a href="https://wa.me/231777666999">WhatsApp +231 777 666 999</a><a href="/services/admin">Service staff</a><a href="/saas">IT &amp; SaaS Console</a></div>
        </section>
      </section>
    </main>
  </div>;
}