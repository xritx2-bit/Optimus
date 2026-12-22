import java.nio.file.*;
import org.objectweb.asm.*;
import org.objectweb.asm.tree.*;

public final class PatchIntegration {
    public static void main(String[] args) throws Exception {
        ClassNode cls=new ClassNode();
        new ClassReader(Files.readAllBytes(Path.of(args[0]))).accept(cls,0);
        if(!cls.name.equals("optimus/Integrations"))throw new IllegalStateException();
        int signed=0, constructors=0;
        for(MethodNode method:cls.methods){
            if(method.name.equals("<init>") && method.desc.equals("(Loptimus/ServerCountdown;)V")){
                for(AbstractInsnNode insn:method.instructions.toArray())if(insn.getOpcode()==Opcodes.RETURN){
                    InsnList hook=new InsnList();
                    hook.add(new VarInsnNode(Opcodes.ALOAD,1));
                    hook.add(new MethodInsnNode(Opcodes.INVOKESTATIC,"optimus/session/ProxySessions","install","(Lorg/bukkit/plugin/java/JavaPlugin;)V",false));
                    method.instructions.insertBefore(insn,hook);constructors++;
                }
            }
            if(method.name.equals("signedIn")&&method.desc.equals("(Lorg/bukkit/entity/Player;)Z")){
                InsnList pre=new InsnList();LabelNode original=new LabelNode();
                pre.add(new VarInsnNode(Opcodes.ALOAD,0));
                pre.add(new FieldInsnNode(Opcodes.GETFIELD,"optimus/Integrations","owner","Loptimus/ServerCountdown;"));
                pre.add(new VarInsnNode(Opcodes.ALOAD,1));
                pre.add(new MethodInsnNode(Opcodes.INVOKESTATIC,"optimus/session/ProxySessions","decision","(Lorg/bukkit/plugin/java/JavaPlugin;Lorg/bukkit/entity/Player;)Ljava/lang/Boolean;",false));
                pre.add(new InsnNode(Opcodes.DUP));pre.add(new JumpInsnNode(Opcodes.IFNULL,original));
                pre.add(new MethodInsnNode(Opcodes.INVOKEVIRTUAL,"java/lang/Boolean","booleanValue","()Z",false));
                pre.add(new InsnNode(Opcodes.IRETURN));pre.add(original);
                pre.add(new FrameNode(Opcodes.F_SAME1,0,null,1,new Object[]{"java/lang/Boolean"}));
                pre.add(new InsnNode(Opcodes.POP));
                method.instructions.insert(pre);signed++;
            }
        }
        if(signed!=1||constructors<1)throw new IllegalStateException("Unexpected integration layout");
        ClassWriter out=new ClassWriter(ClassWriter.COMPUTE_MAXS);cls.accept(out);
        Files.write(Path.of(args[1]),out.toByteArray());
    }
}
